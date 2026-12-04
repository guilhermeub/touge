import { SquareTerminal } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";
import { repositoryCommands, setRepositoryCommands } from "../backend";
import { local } from "../preview";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

/** One `NAME=value` per line. Lines without a name are dropped. */
function parseEnv(text: string): Record<string, string> {
  const pairs = text.split("\n").flatMap((line) => {
    const at = line.indexOf("=");
    const name = line.slice(0, at).trim();
    return at > 0 && name ? [[name, line.slice(at + 1).trim()]] : [];
  });
  return Object.fromEntries(pairs);
}

const printEnv = (env: Record<string, string>) =>
  Object.entries(env)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");

/** A button that opens the commands of the open repository. */
export default function RepositoryCommands() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [setup, setSetup] = useState("");
  const [run, setRun] = useState("");
  const [preview, setPreview] = useState("");
  const [test, setTest] = useState("");
  const [testAfterTurn, setTestAfterTurn] = useState(false);
  const [check, setCheck] = useState("");
  const [env, setEnv] = useState("");
  const [error, setError] = useState<unknown>();

  async function open() {
    setError(undefined);
    try {
      const saved = await repositoryCommands();
      setSetup(saved.setup);
      setRun(saved.run);
      setPreview(saved.preview);
      setTest(saved.test);
      setTestAfterTurn(saved.test_after_turn);
      setCheck(saved.check);
      setEnv(printEnv(saved.env));
    } catch (e) {
      setError(e);
    }
    dialog.current?.showModal();
  }

  useCommands([{ id: "repository-commands", label: t("commands.title"), run: open }]);

  async function save() {
    setError(undefined);
    try {
      await setRepositoryCommands({
        setup: setup.trim(),
        run: run.trim(),
        preview: preview.trim(),
        test: test.trim(),
        test_after_turn: testAfterTurn,
        check: check.trim(),
        env: parseEnv(env),
      });
      dialog.current?.close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <>
      <IconButton label={t("commands.open")} onClick={open}>
        <SquareTerminal aria-hidden="true" size={17} />
      </IconButton>
      <dialog ref={dialog} aria-labelledby="commands-title">
        <h2 id="commands-title">{t("commands.title")}</h2>
        <p>{t("commands.local")}</p>
        <label>
          {t("commands.setup")}
          <input
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={setup}
            onChange={(event) => setSetup(event.target.value)}
          />
          <small>{t("commands.setupHint")}</small>
        </label>
        <label>
          {t("commands.run")}
          <input
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={run}
            onChange={(event) => setRun(event.target.value)}
          />
          <small>{t("commands.runHint")}</small>
        </label>
        <label>
          {t("commands.preview")}
          <input
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder="http://localhost:3000"
            value={preview}
            onChange={(event) => setPreview(event.target.value)}
          />
          <small className={preview.trim() && !local(preview.trim()) ? "warning" : undefined}>
            {t(preview.trim() && !local(preview.trim()) ? "commands.previewNotLocal" : "commands.previewHint")}
          </small>
        </label>
        <label>
          {t("commands.test")}
          <input
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={test}
            onChange={(event) => setTest(event.target.value)}
          />
          <small>{t("commands.testHint")}</small>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={testAfterTurn}
            disabled={!test.trim()}
            onChange={(event) => setTestAfterTurn(event.target.checked)}
          />
          {t("commands.testAfterTurn")}
        </label>
        <label>
          {t("commands.check")}
          <input
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={check}
            onChange={(event) => setCheck(event.target.value)}
          />
          <small>{t("commands.checkHint")}</small>
        </label>
        <label>
          {t("commands.env")}
          <textarea
            rows={3}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder="NAME=value"
            value={env}
            onChange={(event) => setEnv(event.target.value)}
          />
          <small>{t("commands.envHint")}</small>
        </label>
        {error !== undefined && <ErrorMessage error={error} />}
        <div className="choices">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t("commands.cancel")}
          </button>
          <button type="button" className="primary" onClick={save}>
            {t("commands.save")}
          </button>
        </div>
      </dialog>
    </>
  );
}
