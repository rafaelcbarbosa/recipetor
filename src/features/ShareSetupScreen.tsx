import { useState } from "react";
import { Button, PushedNavBar, Segmented } from "../ui";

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
 */
export function ShareSetupScreen({ onBack }: { onBack: () => void }) {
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
      <PushedNavBar title="Share to Recipetor" onBack={onBack} />
      <div className="share-setup-mode">
        <Segmented
          label="Your phone"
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
            <h2>Install the app</h2>
            <ol>
              <li>Open Recipetor in Chrome.</li>
              <li>
                Tap <strong>⋮</strong>, then <strong>Add to Home screen</strong> and choose <strong>Install</strong>.
              </li>
            </ol>
          </section>
          <section>
            <h2>Share a post</h2>
            <ol>
              <li>
                In Instagram, Facebook or TikTok, tap <strong>Share</strong> on the post or video.
              </li>
              <li>
                Tap <strong>Share to…</strong> or <strong>More</strong> (the name depends on the app) and pick{" "}
                <strong>Recipetor</strong>.
              </li>
            </ol>
            <p className="reading-note">
              The link goes straight into your queue. If you aren't signed in, sign in first and the link is kept.
            </p>
          </section>
          <section>
            <h2>Recipetor isn't in the list?</h2>
            <p className="reading-note">
              It only appears once the app is installed from Chrome. If you installed it a while ago, remove it from the
              Home screen and install it again.
            </p>
          </section>
        </article>
      ) : (
        <article className="reading">
          <section>
            <h2>Make an “Add to Recipetor” shortcut</h2>
            <p className="reading-note">
              iPhone doesn't let web apps appear in the share sheet, so a shortcut from Apple's Shortcuts app does it for
              Recipetor. You set it up once.
            </p>
            <ol>
              <li>
                Open <strong>Shortcuts</strong>, tap <strong>+</strong> and name it <strong>Add to Recipetor</strong>.
              </li>
              <li>
                Tap <strong>ⓘ</strong> and turn on <strong>Show in Share Sheet</strong>. Set what it receives to{" "}
                <strong>URLs</strong> and <strong>Text</strong>.
              </li>
              <li>
                Add the action <strong>URL Encode</strong>. Its input is <strong>Shortcut Input</strong>.
              </li>
              <li>
                Add the action <strong>URL</strong>. Paste the address below, then tap at its end and insert the variable{" "}
                <strong>URL Encoded Text</strong>.
              </li>
              <li>
                Add the action <strong>Open URLs</strong> and tap <strong>Done</strong>.
              </li>
            </ol>
            <p className="share-setup-address">{shareAddress}</p>
            <Button kind="tinted" block onClick={() => void copyAddress()}>
              {copied ? "Copied" : "Copy address"}
            </Button>
          </section>
          <section>
            <h2>Share a post</h2>
            <ol>
              <li>
                In Instagram, Facebook or TikTok, tap <strong>Share</strong> on the post or video, then{" "}
                <strong>Share to…</strong> or <strong>More</strong> (the name depends on the app).
              </li>
              <li>
                Pick <strong>Add to Recipetor</strong>.
              </li>
            </ol>
            <p className="reading-note">
              It opens Recipetor in Safari and the link goes straight into your queue. Sign in there the first time: Safari
              and the Home Screen app keep separate sign-ins.
            </p>
          </section>
        </article>
      )}
    </div>
  );
}
