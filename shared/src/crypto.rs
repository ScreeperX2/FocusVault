use sha2::{Digest, Sha256};

const ENVELOPE_MAGIC: &[u8; 8] = b"FVSEAL01";

/// Computes RFC 2104 HMAC-SHA256(key, message).
pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut normalized_key = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let digest = Sha256::digest(key);
        normalized_key[..32].copy_from_slice(&digest);
    } else {
        normalized_key[..key.len()].copy_from_slice(key);
    }

    let mut o_key_pad = [0x5cu8; BLOCK_SIZE];
    let mut i_key_pad = [0x36u8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        o_key_pad[i] ^= normalized_key[i];
        i_key_pad[i] ^= normalized_key[i];
    }

    let mut inner = Sha256::new();
    inner.update(i_key_pad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(o_key_pad);
    outer.update(inner_hash);
    outer.finalize().into()
}

/// Derives a keystream block using SHA256(key || nonce || counter) and XORs the buffer.
fn xor_keystream(key: &[u8; 32], nonce: &[u8; 16], data: &mut [u8]) {
    let mut counter: u64 = 0;
    for chunk in data.chunks_mut(32) {
        let mut hasher = Sha256::new();
        hasher.update(key);
        hasher.update(nonce);
        hasher.update(counter.to_le_bytes());
        let block = hasher.finalize();
        for (b, k) in chunk.iter_mut().zip(block.iter()) {
            *b ^= *k;
        }
        counter += 1;
    }
}

/// Seals plaintext JSON into an obfuscated, HMAC-authenticated binary envelope.
/// Layout: [MAGIC: 8] [NONCE: 16] [HMAC_TAG: 32] [CIPHERTEXT: N]
pub fn seal_bytes(master_key: &[u8; 32], nonce: [u8; 16], plaintext: &[u8]) -> Vec<u8> {
    let mut ciphertext = plaintext.to_vec();
    xor_keystream(master_key, &nonce, &mut ciphertext);

    let mut auth_input = Vec::with_capacity(8 + 16 + ciphertext.len());
    auth_input.extend_from_slice(ENVELOPE_MAGIC);
    auth_input.extend_from_slice(&nonce);
    auth_input.extend_from_slice(&ciphertext);
    let tag = hmac_sha256(master_key, &auth_input);

    let mut out = Vec::with_capacity(8 + 16 + 32 + ciphertext.len());
    out.extend_from_slice(ENVELOPE_MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&tag);
    out.extend_from_slice(&ciphertext);
    out
}

/// Verifies HMAC integrity and decrypts a sealed envelope.
pub fn unseal_bytes(master_key: &[u8; 32], sealed: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER_LEN: usize = 8 + 16 + 32;
    if sealed.len() < HEADER_LEN {
        return Err("Sealed vault payload is truncated".to_string());
    }
    if &sealed[..8] != ENVELOPE_MAGIC {
        return Err("Invalid sealed vault magic header".to_string());
    }

    let nonce: [u8; 16] = sealed[8..24]
        .try_into()
        .map_err(|_| "Invalid nonce slice".to_string())?;
    let expected_tag: [u8; 32] = sealed[24..56]
        .try_into()
        .map_err(|_| "Invalid HMAC tag slice".to_string())?;
    let ciphertext = &sealed[56..];

    let mut auth_input = Vec::with_capacity(8 + 16 + ciphertext.len());
    auth_input.extend_from_slice(ENVELOPE_MAGIC);
    auth_input.extend_from_slice(&nonce);
    auth_input.extend_from_slice(ciphertext);
    let actual_tag = hmac_sha256(master_key, &auth_input);

    // Constant-time comparison
    let mut diff = 0u8;
    for (a, b) in actual_tag.iter().zip(expected_tag.iter()) {
        diff |= a ^ b;
    }
    if diff != 0 {
        return Err("Vault tamper detected: HMAC verification failed".to_string());
    }

    let mut plaintext = ciphertext.to_vec();
    xor_keystream(master_key, &nonce, &mut plaintext);
    Ok(plaintext)
}

/// Generates a deterministic-free 16-byte nonce from high-resolution time + PID + counter.
pub fn generate_nonce(counter: u64) -> [u8; 16] {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(pid.to_le_bytes());
    hasher.update(counter.to_le_bytes());
    let digest = hasher.finalize();
    let mut nonce = [0u8; 16];
    nonce.copy_from_slice(&digest[..16]);
    nonce
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn hex_decode(s: &str) -> Result<Vec<u8>, String> {
    if s.len() % 2 != 0 {
        return Err("Odd hex length".to_string());
    }
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks(2) {
        let hi = (pair[0] as char)
            .to_digit(16)
            .ok_or_else(|| "Invalid hex char".to_string())?;
        let lo = (pair[1] as char)
            .to_digit(16)
            .ok_or_else(|| "Invalid hex char".to_string())?;
        out.push(((hi << 4) | lo) as u8);
    }
    Ok(out)
}
