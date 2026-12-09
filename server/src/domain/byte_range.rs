//! Which part of a file a player asks for (`Range: bytes=...`), so a video can start at once and be jumped about in.

#[cfg(test)]
mod tests;

/// What to send back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asked {
    /// The whole file: no ask, or one this program does not do (several pieces, or not readable).
    Whole,
    /// These bytes, both ends included. `to` is never past the file's last byte.
    Piece { from: u64, to: u64 },
    /// Nothing of the file lies in what was asked.
    Unsatisfiable,
}

/// The ask in the `Range` header of a file `total` bytes long.
pub fn read(header: Option<&str>, total: u64) -> Asked {
    let Some(last) = total.checked_sub(1) else {
        return Asked::Whole;
    };
    let Some(spec) = header
        .and_then(|text| text.trim().strip_prefix("bytes="))
        .filter(|spec| !spec.contains(','))
    else {
        return Asked::Whole;
    };
    let Some((start, end)) = spec.trim().split_once('-') else {
        return Asked::Whole;
    };
    let (start, end) = (start.trim(), end.trim());

    if start.is_empty() {
        // the last `n` bytes
        return match end.parse::<u64>() {
            Ok(0) => Asked::Unsatisfiable,
            Ok(n) => Asked::Piece {
                from: total.saturating_sub(n),
                to: last,
            },
            Err(_) => Asked::Whole,
        };
    }
    let Ok(from) = start.parse::<u64>() else {
        return Asked::Whole;
    };
    let to = if end.is_empty() {
        last
    } else {
        match end.parse::<u64>() {
            Ok(to) if to >= from => to.min(last),
            _ => return Asked::Whole,
        }
    };
    if from > last {
        Asked::Unsatisfiable
    } else {
        Asked::Piece { from, to }
    }
}
