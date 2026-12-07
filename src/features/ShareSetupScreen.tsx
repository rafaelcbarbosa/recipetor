import { useState } from "react";
import { Button, PushedNavBar, Segmented } from "../ui";
import { useT } from "../lib/i18n";

type Platform = "iphone" | "android";

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "iphone";
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  return "iphone";
}

/**
 * Share to Recipetor (DESIGN.md 4.19), from Instagram, Facebook or TikTok: a reading screen pushed from You and from the Add tab.
 * Android lists Recipetor in the share sheet once installed (the manifest's share_target). iPhone web
 * apps can't be share targets, so it explains a two-action Apple Shortcut that opens /share?url=….
 * Button and action names are the ones iOS and Android show in the reader's language.
 */
export function ShareSetupScreen({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [copied, setCopied] = useState(false);
  const shareAddress = `${window.location.origin}/share?url=`;

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(shareAddress);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="reading-screen ui-root">
      <PushedNavBar title={t("share.setup.title")} onBack={onBack} />
      <div className="share-setup-mode">
        <Segmented
          label={t("shareSetup.phone")}
          value={platform}
          onChange={setPlatform}
          role="tablist"
          options={[
            { value: "iphone", label: "iPhone" },
            { value: "android", label: "Android" },
          ]}
        />
      </div>

      {platform === "android" ? (
        <article className="reading">
          <section>
            <h2>{t("shareSetup.android.install")}</h2>
            <ol>
              <li>{t("shareSetup.android.install1")}</li>
              <li>{t.rich("shareSetup.android.install2")}</li>
            </ol>
          </section>
          <section>
            <h2>{t("shareSetup.sharePost")}</h2>
            <ol>
              <li>{t.rich("shareSetup.android.share1")}</li>
              <li>{t.rich("shareSetup.android.share2")}</li>
            </ol>
            <p className="reading-note">{t("shareSetup.android.shareNote")}</p>
          </section>
          <section>
            <h2>{t("shareSetup.android.missing")}</h2>
            <p className="reading-note">{t("shareSetup.android.missingNote")}</p>
          </section>
        </article>
      ) : (
        <article className="reading">
          <section>
            <h2>{t("shareSetup.iphone.title")}</h2>
            <p className="reading-note">{t("shareSetup.iphone.intro")}</p>
            <ol>
              <li>{t.rich("shareSetup.iphone.step1")}</li>
              <li>{t.rich("shareSetup.iphone.step2")}</li>
              <li>{t.rich("shareSetup.iphone.step3")}</li>
              <li>{t.rich("shareSetup.iphone.step4")}</li>
              <li>{t.rich("shareSetup.iphone.step5")}</li>
            </ol>
            <p className="share-setup-address">{shareAddress}</p>
            <Button kind="tinted" block onClick={() => void copyAddress()}>
              {copied ? t("settings.copied") : t("shareSetup.copyAddress")}
            </Button>
          </section>
          <section>
            <h2>{t("shareSetup.sharePost")}</h2>
            <ol>
              <li>{t.rich("shareSetup.iphone.share1")}</li>
              <li>{t.rich("shareSetup.iphone.share2")}</li>
            </ol>
            <p className="reading-note">{t("shareSetup.iphone.shareNote")}</p>
          </section>
        </article>
      )}
    </div>
  );
}
