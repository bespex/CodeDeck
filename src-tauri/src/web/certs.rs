//! CodeDeck's own certificate authority for web access (docs/WEBZUGRIFF.md 3): made once per computer,
//! installed once per device, and a server certificate from it for the addresses the computer has now.
//!
//! The authority may only vouch for this computer's name (`<host>.local`) and for private addresses
//! (name constraints): even with its key, no other site could be faked. Private ranges rather than the
//! one address of today, or every device would have to install it again when the router hands out
//! another address. Probe on Android 17 with Chrome 159: accepted (`docs/WEBZUGRIFF.md` 3.1).

use std::net::IpAddr;
use std::path::{Path, PathBuf};

use rcgen::{BasicConstraints, CertificateParams, CidrSubnet, DistinguishedName, DnType, ExtendedKeyUsagePurpose, GeneralSubtree, IsCa, KeyPair, KeyUsagePurpose, NameConstraints, SerialNumber};
use serde::{Deserialize, Serialize};
use time::{Duration, OffsetDateTime};

/// What the server needs: its certificate and key, both DER.
pub struct ServerCert {
    pub cert: Vec<u8>,
    pub key: Vec<u8>,
}

/// Which names the server certificate on disk was made for, and until when it holds.
#[derive(Serialize, Deserialize, Default, PartialEq, Debug)]
struct Made {
    names: Vec<String>,
    until: i64,
}

fn dir() -> Option<PathBuf> {
    crate::config::file("web")
}

/// The authority as devices install it (PEM); made on first use.
pub fn authority_pem() -> Result<String, String> {
    let dir = dir().ok_or("no config directory")?;
    authority(&dir).map(|(_, pem)| pem)
}

/// The authority's key and its certificate as installed. The certificate is made once and kept
/// as it is: devices trust exactly these bytes.
fn authority(dir: &Path) -> Result<(KeyPair, String), String> {
    let (key_file, cert_file) = (dir.join("ca.key"), dir.join("ca.crt"));
    if let (Ok(key), Ok(cert)) = (std::fs::read_to_string(&key_file), std::fs::read_to_string(&cert_file)) {
        return Ok((KeyPair::from_pem(&key).map_err(|e| e.to_string())?, cert));
    }
    let key = KeyPair::generate().map_err(|e| e.to_string())?;
    let mut params = authority_params(&host());
    params.not_before = OffsetDateTime::now_utc() - Duration::days(1);
    params.not_after = OffsetDateTime::now_utc() + Duration::days(3650);
    params.serial_number = Some(serial());
    let cert = params.self_signed(&key).map_err(|e| e.to_string())?.pem();
    private(&key_file, key.serialize_pem().as_bytes())?;
    crate::config::write(&cert_file, cert.as_bytes())?;
    Ok((key, cert))
}

/// The authority's parameters: what makes it an authority and what it may vouch for. Signing needs
/// only its name and key, so these are made anew each time rather than read back from the file.
fn authority_params(host: &str) -> CertificateParams {
    let mut params = CertificateParams::default();
    params.distinguished_name = DistinguishedName::new();
    params.distinguished_name.push(DnType::CommonName, format!("CodeDeck on {host}"));
    params.distinguished_name.push(DnType::OrganizationName, "CodeDeck");
    params.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
    params.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign];
    params.name_constraints = Some(NameConstraints {
        permitted_subtrees: vec![
            GeneralSubtree::DnsName(format!("{host}.local")),
            GeneralSubtree::IpAddress(CidrSubnet::V4([10, 0, 0, 0], [255, 0, 0, 0])),
            GeneralSubtree::IpAddress(CidrSubnet::V4([172, 16, 0, 0], [255, 240, 0, 0])),
            GeneralSubtree::IpAddress(CidrSubnet::V4([192, 168, 0, 0], [255, 255, 0, 0])),
        ],
        excluded_subtrees: vec![],
    });
    params
}

/// The server certificate for these names (addresses and `<host>.local`): the one on disk while it
/// fits and holds for another month, else a new one.
pub fn server(names: &[String]) -> Result<ServerCert, String> {
    server_in(&dir().ok_or("no config directory")?, names)
}

fn server_in(dir: &Path, names: &[String]) -> Result<ServerCert, String> {
    let (cert_file, key_file, made_file) = (dir.join("server.der"), dir.join("server.key.der"), dir.join("server.json"));
    let made: Made = crate::store::read(&made_file);
    let fresh = OffsetDateTime::now_utc() + Duration::days(30);
    if made.names == names && made.until > fresh.unix_timestamp() {
        if let (Ok(cert), Ok(key)) = (std::fs::read(&cert_file), std::fs::read(&key_file)) {
            return Ok(ServerCert { cert, key });
        }
    }
    let (ca_key, _) = authority(dir)?;
    let issuer = authority_params(&host()).self_signed(&ca_key).map_err(|e| e.to_string())?;
    let key = KeyPair::generate().map_err(|e| e.to_string())?;
    let mut params = CertificateParams::new(names.to_vec()).map_err(|e| e.to_string())?;
    params.distinguished_name = DistinguishedName::new();
    params.distinguished_name.push(DnType::CommonName, format!("{}.local", host()));
    params.is_ca = IsCa::ExplicitNoCa;
    params.key_usages = vec![KeyUsagePurpose::DigitalSignature];
    params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    params.use_authority_key_identifier_extension = true;
    params.serial_number = Some(serial());
    let now = OffsetDateTime::now_utc();
    params.not_before = now - Duration::days(1);
    // Browsers refuse server certificates that hold longer than 398 days
    params.not_after = now + Duration::days(397);
    let until = params.not_after.unix_timestamp();
    let cert = params.signed_by(&key, &issuer, &ca_key).map_err(|e| e.to_string())?;
    let (cert, key) = (cert.der().to_vec(), key.serialize_der());
    crate::config::write(&cert_file, &cert)?;
    private(&key_file, &key)?;
    crate::store::write(&made_file, &Made { names: names.to_vec(), until })?;
    Ok(ServerCert { cert, key })
}

/// The names the certificate covers: this computer's `.local` name and its private addresses.
pub fn names_for(addresses: &[IpAddr]) -> Vec<String> {
    let mut names = vec![format!("{}.local", host())];
    names.extend(addresses.iter().map(|a| a.to_string()));
    names
}

/// This computer's name, as it announces itself in the local network.
pub fn host() -> String {
    std::fs::read_to_string("/proc/sys/kernel/hostname").map(|h| h.trim().to_string()).ok().filter(|h| !h.is_empty()).unwrap_or_else(|| "localhost".into())
}

fn serial() -> SerialNumber {
    SerialNumber::from_slice(&super::random::<16>())
}

/// Writes a key only its owner can read.
fn private(file: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::remove_file(file);
    let mut f = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(file).map_err(|e| format!("{}: {e}", file.display()))?;
    f.write_all(bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_authority_vouches_only_for_this_computer_and_private_addresses() {
        let params = authority_params("box");
        let permitted = params.name_constraints.unwrap().permitted_subtrees;
        assert!(permitted.contains(&GeneralSubtree::DnsName("box.local".into())));
        assert_eq!(permitted.len(), 4);
        assert!(matches!(params.is_ca, IsCa::Ca(BasicConstraints::Constrained(0))));
    }

    #[test]
    fn a_server_certificate_is_made_once_and_again_for_other_names() {
        let dir = std::env::temp_dir().join(format!("codedeck-certs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let names = vec![format!("{}.local", host()), "192.168.1.5".to_string()];
        let first = server_in(&dir, &names).unwrap();
        assert_eq!(server_in(&dir, &names).unwrap().cert, first.cert);
        let ca = std::fs::read_to_string(dir.join("ca.crt")).unwrap();
        let other = server_in(&dir, &[format!("{}.local", host()), "192.168.1.6".to_string()]).unwrap();
        assert_ne!(other.cert, first.cert);
        // The authority stays what devices installed
        assert_eq!(std::fs::read_to_string(dir.join("ca.crt")).unwrap(), ca);
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(dir.join("ca.key")).unwrap().permissions().mode() & 0o777, 0o600);
        if std::env::var_os("CODEDECK_KEEP_CERTS").is_none() {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
