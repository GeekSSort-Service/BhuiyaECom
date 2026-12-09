//! Settings read from the environment (CLAUDE.md rule 10).

use std::fmt;
use std::net::{Ipv4Addr, SocketAddr};

/// Where the storefront looks for the backend by default is `localhost:9000`.
const DEFAULT_BIND_ADDR: SocketAddr =
    SocketAddr::new(std::net::IpAddr::V4(Ipv4Addr::LOCALHOST), 9000);

pub struct Config {
    pub database_url: String,
    pub bind_addr: SocketAddr,
    pub publishable_key: Option<String>,
    pub upload_dir: std::path::PathBuf,
    pub public_url: String,
    pub admin_origins: Vec<String>,
    /// `API_DOCS=on`: the server shows its own Swagger page at `/docs`.
    pub api_docs: bool,
    /// Names only when printed.
    pub couriers: crate::couriers::Keys,
    /// SMS, e-mail and Telegram (keys hidden when printed).
    pub messaging: crate::jobs::send::Messaging,
}

/// The database address carries the password, so printing the settings leaves it out.
impl fmt::Debug for Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Config")
            .field("database_url", &"(hidden)")
            .field("bind_addr", &self.bind_addr)
            .field("publishable_key", &self.publishable_key)
            .field("upload_dir", &self.upload_dir)
            .field("public_url", &self.public_url)
            .field("admin_origins", &self.admin_origins)
            .field("api_docs", &self.api_docs)
            .field("couriers", &self.couriers)
            .field("messaging", &self.messaging)
            .finish()
    }
}

/// Names the setting, never its value.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("{0} is not set")]
    Missing(&'static str),
    #[error("{0} is not valid")]
    Invalid(&'static str),
}

impl Config {
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let set = |name: &'static str| lookup(name).filter(|value| !value.trim().is_empty());

        let database_url = set("DATABASE_URL").ok_or(ConfigError::Missing("DATABASE_URL"))?;
        let bind_addr = match set("BIND_ADDR") {
            Some(value) => value
                .parse()
                .map_err(|_| ConfigError::Invalid("BIND_ADDR"))?,
            None => DEFAULT_BIND_ADDR,
        };

        let public_url = set("PUBLIC_URL").unwrap_or_else(|| "http://localhost:9000".to_owned());
        if !public_url.starts_with("http://") && !public_url.starts_with("https://") {
            return Err(ConfigError::Invalid("PUBLIC_URL"));
        }

        // the web addresses the admin screens are opened at. A browser origin: scheme, host and port, nothing after.
        let admin_origins = set("ADMIN_ORIGIN")
            .map(|list| {
                list.split(',')
                    .map(|origin| origin.trim().trim_end_matches('/').to_owned())
                    .map(|origin| {
                        let rest = origin
                            .strip_prefix("http://")
                            .or_else(|| origin.strip_prefix("https://"));
                        match rest {
                            Some(host) if !host.is_empty() && !host.contains('/') => Ok(origin),
                            _ => Err(ConfigError::Invalid("ADMIN_ORIGIN")),
                        }
                    })
                    .collect::<Result<Vec<_>, _>>()
            })
            .transpose()?
            .unwrap_or_default();

        Ok(Self {
            database_url,
            bind_addr,
            publishable_key: set("PUBLISHABLE_KEY"),
            upload_dir: set("UPLOAD_DIR").map_or_else(|| "uploads".into(), Into::into),
            public_url: public_url.trim_end_matches('/').to_owned(),
            admin_origins,
            api_docs: set("API_DOCS").as_deref() == Some("on"),
            couriers: crate::couriers::Keys::from_lookup(&lookup),
            messaging: crate::jobs::send::Messaging::from_lookup(&lookup)?,
        })
    }
}
