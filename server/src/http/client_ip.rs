//! Whose request is this? (spec/06, B1)

use std::net::{IpAddr, SocketAddr};

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;

/// The address to count limits by. A forwarding header is believed only when the connection comes from a private
/// network: our website or proxy. A stranger on the internet cannot claim to be someone else.
pub fn client_ip(peer: Option<IpAddr>, cf: Option<&str>, forwarded: Option<&str>) -> String {
    let Some(peer) = peer.map(|ip| ip.to_canonical()) else {
        return "unknown".to_owned();
    };
    let private = match peer {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local(),
    };
    let claimed = |header: Option<&str>| {
        header
            .and_then(|value| value.split(',').next())
            .and_then(|first| first.trim().parse::<IpAddr>().ok())
    };
    private
        .then(|| claimed(cf).or_else(|| claimed(forwarded)))
        .flatten()
        .unwrap_or(peer)
        .to_string()
}

/// [`client_ip`] of the request being handled.
pub struct ClientIp(pub String);

impl<S: Send + Sync> FromRequestParts<S> for ClientIp {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let peer = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ConnectInfo(address)| address.ip());
        let header = |name: &str| {
            parts
                .headers
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        Ok(ClientIp(client_ip(
            peer,
            header("cf-connecting-ip"),
            header("x-forwarded-for"),
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::client_ip;
    use std::net::IpAddr;

    fn from(peer: &str, cf: Option<&str>, forwarded: Option<&str>) -> String {
        client_ip(Some(peer.parse::<IpAddr>().unwrap()), cf, forwarded)
    }

    #[test]
    fn a_stranger_cannot_claim_to_be_someone_else() {
        assert_eq!(
            from("203.0.113.9", Some("198.51.100.1"), Some("198.51.100.2")),
            "203.0.113.9"
        );
    }

    #[test]
    fn our_own_website_or_proxy_may_say_who_the_shopper_is() {
        for peer in [
            "127.0.0.1",
            "10.0.0.5",
            "172.20.1.1",
            "192.168.1.2",
            "::1",
            "fd00::7",
            "::ffff:127.0.0.1",
        ] {
            assert_eq!(
                from(peer, Some("198.51.100.1"), Some("198.51.100.2")),
                "198.51.100.1",
                "{peer}"
            );
        }
        assert_eq!(
            from("127.0.0.1", None, Some(" 198.51.100.2 , 10.0.0.1")),
            "198.51.100.2"
        );
    }

    #[test]
    fn nonsense_in_the_headers_is_ignored() {
        assert_eq!(from("127.0.0.1", Some("me"), Some("")), "127.0.0.1");
        assert_eq!(from("::ffff:203.0.113.9", None, None), "203.0.113.9");
        assert_eq!(client_ip(None, Some("198.51.100.1"), None), "unknown");
    }
}
