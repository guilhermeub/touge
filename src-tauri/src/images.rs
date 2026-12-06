//! The images that the user gives an agent with a message. Each is a file in
//! Touge's own folder, under its task, and the conversation keeps its name.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::base64;
use crate::error::{Error, Result};

/// The most that one image may weigh.
pub const MAX_BYTES: usize = 5 * 1024 * 1024;
/// The most images that one message may have.
pub const MAX_IMAGES: usize = 8;

/// The kinds of image that agents take, and the ending of each one's file.
const KINDS: [(&str, &str); 4] = [
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/gif", "gif"),
    ("image/webp", "webp"),
];

/// An image as it travels: to Touge from the screen, and to the agent.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
pub struct Picture {
    pub mime: String,
    /// The image's bytes in base64.
    pub data: String,
}

/// Fails if a message may not carry `pictures`, before anything is kept.
pub fn check(pictures: &[Picture]) -> Result<()> {
    if pictures.len() > MAX_IMAGES {
        return Err(Error::TooManyImages);
    }
    for picture in pictures {
        if !KINDS.iter().any(|(mime, _)| *mime == picture.mime) {
            return Err(Error::ImageType);
        }
        // Four letters of base64 are three bytes.
        if picture.data.len() / 4 * 3 > MAX_BYTES + 2 {
            return Err(Error::ImageTooLarge);
        }
    }
    Ok(())
}

/// Where the images of every task are.
pub struct Images(PathBuf);

impl Images {
    pub fn new(folder: PathBuf) -> Self {
        Self(folder)
    }

    fn folder(&self, task: i64) -> PathBuf {
        self.0.join(task.to_string())
    }

    /// Keeps an image of a task and returns its name. The name comes from
    /// the image's bytes, so the same image is kept once.
    pub fn save(&self, task: i64, picture: &Picture) -> Result<String> {
        check(std::slice::from_ref(picture))?;
        let ending = KINDS.iter().find(|(mime, _)| *mime == picture.mime);
        let (_, ending) = ending.ok_or(Error::ImageType)?;
        let bytes = base64::decode(&picture.data).ok_or(Error::ImageType)?;
        if bytes.len() > MAX_BYTES {
            return Err(Error::ImageTooLarge);
        }
        let mut hasher = DefaultHasher::new();
        bytes.hash(&mut hasher);
        let name = format!("{:016x}.{ending}", hasher.finish());
        let folder = self.folder(task);
        let failed = |e: std::io::Error| Error::Image(e.to_string());
        std::fs::create_dir_all(&folder).map_err(failed)?;
        std::fs::write(folder.join(&name), bytes).map_err(failed)?;
        Ok(name)
    }

    /// Reads an image that `save` named. Any other name is refused, so that
    /// nothing outside the task's images can be read.
    pub fn read(&self, task: i64, name: &str) -> Result<Picture> {
        let unknown = || Error::Image(name.to_owned());
        let (stem, ending) = name.split_once('.').ok_or_else(unknown)?;
        let plain = stem.len() == 16 && stem.bytes().all(|byte| byte.is_ascii_hexdigit());
        let kind = KINDS.iter().find(|(_, known)| *known == ending);
        let (Some((mime, _)), true) = (kind, plain) else {
            return Err(unknown());
        };
        let bytes = std::fs::read(self.folder(task).join(name))
            .map_err(|e| Error::Image(format!("{name}: {e}")))?;
        Ok(Picture {
            mime: (*mime).to_owned(),
            data: base64::encode(&bytes),
        })
    }

    /// Deletes every image of a task. Fine if it has none.
    pub fn delete(&self, task: i64) {
        let _ = std::fs::remove_dir_all(self.folder(task));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(bytes: &[u8]) -> Picture {
        Picture {
            mime: "image/png".into(),
            data: base64::encode(bytes),
        }
    }

    #[test]
    fn keeps_an_image_once_and_reads_it_back() {
        let folder = tempfile::tempdir().unwrap();
        let images = Images::new(folder.path().join("images"));
        let picture = png(b"not really a png");

        let name = images.save(7, &picture).unwrap();
        assert_eq!(images.save(7, &picture).unwrap(), name);
        assert!(name.ends_with(".png"));
        assert_eq!(
            std::fs::read_dir(folder.path().join("images/7"))
                .unwrap()
                .count(),
            1
        );
        assert_eq!(images.read(7, &name).unwrap(), picture);

        // Another task does not see it, and deleting a task takes its images.
        assert!(images.read(8, &name).is_err());
        images.delete(7);
        assert!(images.read(7, &name).is_err());
        images.delete(7);
    }

    #[test]
    fn refuses_what_a_message_may_not_carry() {
        let folder = tempfile::tempdir().unwrap();
        let images = Images::new(folder.path().to_owned());

        let svg = Picture {
            mime: "image/svg+xml".into(),
            data: base64::encode(b"<svg/>"),
        };
        assert_eq!(images.save(1, &svg), Err(Error::ImageType));
        let broken = Picture {
            mime: "image/png".into(),
            data: "not base64".into(),
        };
        assert_eq!(images.save(1, &broken), Err(Error::ImageType));
        let large = png(&vec![0; MAX_BYTES + 1]);
        assert_eq!(images.save(1, &large), Err(Error::ImageTooLarge));
        assert_eq!(
            images.save(1, &png(&vec![0; MAX_BYTES])).map(|_| ()),
            Ok(())
        );

        let many = vec![png(b"a"); MAX_IMAGES + 1];
        assert_eq!(check(&many), Err(Error::TooManyImages));
        assert_eq!(check(&many[1..]), Ok(()));
    }

    #[test]
    fn reads_only_names_that_it_gave() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("secret.png"), b"x").unwrap();
        let images = Images::new(folder.path().join("images"));
        let name = images.save(1, &png(b"a")).unwrap();

        for name in [
            "../../secret.png",
            "../secret.png",
            "secret.png",
            &format!("../1/{name}"),
        ] {
            assert!(
                matches!(images.read(1, name), Err(Error::Image(_))),
                "{name}"
            );
        }
        assert!(images.read(1, &name.replace(".png", ".exe")).is_err());
    }
}
