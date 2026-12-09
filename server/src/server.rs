//! Taking the port the server listens on, serving on it, and stopping.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

use axum::Router;
use tokio::net::{TcpListener, TcpStream};
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::oneshot;

#[derive(Debug, thiserror::Error)]
pub enum ListenError {
    #[error(
        "port {0} is already in use by another program: stop it, or set BIND_ADDR to another port"
    )]
    InUse(u16),
    #[error(transparent)]
    Bind(#[from] std::io::Error),
}

/// Listens on `address`, unless some other program already answers on that port.
///
/// The system alone is not enough: beside a program listening on every address it lets this one listen on
/// `127.0.0.1`, and then `localhost` (the browser, the website) still reaches the other program.
pub async fn listen(address: SocketAddr) -> Result<TcpListener, ListenError> {
    for there in places_to_ask(address) {
        if answers(there).await {
            return Err(ListenError::InUse(address.port()));
        }
    }
    Ok(TcpListener::bind(address).await?)
}

/// How long requests already in progress may take after a stop is asked for. A courier or SMS call may take 20
/// seconds, and cutting one off can leave a parcel booked there but not here. `compose.yaml` waits longer than this
/// (`stop_grace_period`) before it kills the program.
pub const STOP_GRACE: Duration = Duration::from_secs(25);

/// Serves `app` until `stop` completes. Then no new connection is taken, requests in progress are finished, and after
/// `grace` the server returns even if some are still not done.
///
/// The background workers are not waited for: they end with the program, and pick their work up again next time.
pub async fn serve(
    listener: TcpListener,
    app: Router,
    stop: impl Future<Output = ()> + Send + 'static,
    grace: Duration,
) -> std::io::Result<()> {
    let (asked, was_asked) = oneshot::channel();
    // the caller's address is needed to limit sign-ins
    let serving = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async move {
        stop.await;
        // nobody listens only when the server has already ended
        let _ = asked.send(());
    });
    let time_is_up = async move {
        match was_asked.await {
            Ok(()) => tokio::time::sleep(grace).await,
            Err(_) => std::future::pending().await,
        }
    };

    tokio::select! {
        ended = serving.into_future() => ended,
        () = time_is_up => {
            tracing::warn!("stopping with requests still unfinished after {} seconds", grace.as_secs());
            Ok(())
        }
    }
}

/// Completes when the program is asked to stop: SIGTERM (what stops a container) or SIGINT (Ctrl+C). Asking is heard
/// from the moment this function returns.
pub fn stop_requested() -> std::io::Result<impl Future<Output = ()> + Send + 'static> {
    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    Ok(async move {
        tokio::select! {
            _ = terminate.recv() => {}
            _ = interrupt.recv() => {}
        }
        tracing::info!("asked to stop: finishing the requests in progress");
    })
}

/// Where a client of this server could knock: the address itself, or both meanings of `localhost`.
fn places_to_ask(address: SocketAddr) -> Vec<SocketAddr> {
    // port 0 asks the system for a free one
    if address.port() == 0 {
        return Vec::new();
    }
    let ip = address.ip();
    let mut hosts = Vec::new();
    if !ip.is_unspecified() {
        hosts.push(ip);
    }
    if ip.is_unspecified() || ip.is_loopback() {
        hosts.push(IpAddr::V4(Ipv4Addr::LOCALHOST));
        hosts.push(IpAddr::V6(Ipv6Addr::LOCALHOST));
    }
    hosts
        .into_iter()
        .map(|host| SocketAddr::new(host, address.port()))
        .collect()
}

/// A refusal, an error (no IPv6 here) or silence all mean nobody is there.
async fn answers(there: SocketAddr) -> bool {
    let knock = TcpStream::connect(there);
    matches!(
        tokio::time::timeout(Duration::from_millis(300), knock).await,
        Ok(Ok(_))
    )
}
