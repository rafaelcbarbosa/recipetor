import { PushedNavBar } from "../ui";
import { useT } from "../lib/i18n";

/** Privacy (DESIGN.md 4.15): a reading screen, Title 3 headings over Callout paragraphs, no groups. */
export function PrivacyScreen({ onBack }: { onBack: () => void }) {
  const t = useT();
  return (
    <div className="reading-screen ui-root">
      <PushedNavBar title={t("screen.privacy")} onBack={onBack} />
      <article className="reading">
        <section>
          <h2>{t("privacy.store.title")}</h2>
          <p>{t("privacy.store.body")}</p>
        </section>

        <section>
          <h2>{t("privacy.public.title")}</h2>
          <p>{t.parts("privacy.public.body", { public: <strong key="public">{t("privacy.public.word")}</strong> })}</p>
          <p>{t("privacy.public.never")}</p>
        </section>

        <section>
          <h2>{t("privacy.class.title")}</h2>
          <p>{t("privacy.class.body")}</p>
        </section>

        <section>
          <h2>{t("privacy.controls.title")}</h2>
          <ul>
            <li>{t("privacy.controls.visibility")}</li>
            <li>{t("privacy.controls.delete")}</li>
            <li>{t("privacy.controls.admins")}</li>
            <li>{t("privacy.controls.leave")}</li>
          </ul>
        </section>

        <section>
          <h2>{t("privacy.fair.title")}</h2>
          <p>{t("privacy.fair.body")}</p>
        </section>

        <p className="reading-note">{t("privacy.questions")}</p>
      </article>
    </div>
  );
}
