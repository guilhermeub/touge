import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { taskImage } from "../backend";
import { toBlob } from "../pictures";

// One address for each image that was shown, for as long as the window lives: a conversation is drawn often.
const addresses = new Map<string, Promise<string>>();

function addressOf(task: number, name: string) {
  const key = `${task}/${name}`;
  let address = addresses.get(key);
  if (!address) {
    address = taskImage(task, name).then((picture) => URL.createObjectURL(toBlob(picture)));
    addresses.set(key, address);
    // A failure is tried again the next time.
    address.catch(() => addresses.delete(key));
  }
  return address;
}

function TaskImage({ task, name, label }: { task: number; name: string; label: string }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [large, setLarge] = useState(false);

  useEffect(() => {
    let current = true;
    addressOf(task, name).then(
      (address) => current && setUrl(address),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [task, name]);

  if (failed) return <span className="muted">{t("chat.imageGone")}</span>;
  if (!url) return null;
  return (
    <button
      type="button"
      className={large ? "large" : undefined}
      aria-pressed={large}
      title={t(large ? "chat.smaller" : "chat.larger")}
      onClick={() => setLarge(!large)}
    >
      <img src={url} alt={label} />
    </button>
  );
}

/** The images that went with a message, small until one is clicked. */
export default function TaskImages({ task, names }: { task: number; names: string[] }) {
  const { t } = useTranslation();
  return (
    <ul className="pictures" aria-label={t("chat.images")}>
      {names.map((name, i) => (
        <li key={name}>
          <TaskImage task={task} name={name} label={t("chat.image", { number: i + 1 })} />
        </li>
      ))}
    </ul>
  );
}
