import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import en from "../src/i18n/en.json" with { type: "json" };
import ptBR from "../src/i18n/pt-BR.json" with { type: "json" };

/**
 * The page's language (DESIGN.md 2.9): the first of English or Portuguese in the browser's
 * Accept-Language, as the app picks it from navigator.languages. Text comes from the app's catalogs.
 */
export function pageLanguage(request) {
  const header = String(request.headers?.["accept-language"] ?? "");
  for (const part of header.split(",")) {
    const code = part.split(";")[0].trim();
    if (/^pt(-|_|$)/i.test(code)) return "pt-BR";
    if (/^en(-|_|$)/i.test(code)) return "en";
  }
  return "en";
}

function text(language, key) {
  return (language === "pt-BR" ? ptBR : en)[key] ?? en[key];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncate(value, length) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function publicOrigin(request) {
  const configured = process.env.RECIPETOR_PUBLIC_ORIGIN || process.env.RECIPETOR_ORIGIN;
  if (configured) return configured.replace(/\/$/, "");
  const forwarded = request.headers["x-forwarded-proto"];
  const protocol = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || "http";
  return `${protocol}://${request.headers.host ?? "localhost"}`;
}

function withMeta(html, { title, description, image, url, noindex = false, jsonLd = null }) {
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    noindex ? `<meta name="robots" content="noindex, nofollow">` : "",
    image ? `<meta property="og:image" content="${escapeHtml(image)}">` : "",
    jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : "",
  ]
    .filter(Boolean)
    .join("\n    ");

  let output = html;
  // Drop the generic document title and description from the built shell.
  output = output.replace(/<title>[\s\S]*?<\/title>/i, "");
  output = output.replace(/<meta\s+name="description"[^>]*>/i, "");
  output = output.replace(/<\/head>/i, `    ${tags}\n  </head>`);
  return output;
}

function sendHtml(response, status, html) {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
    "Content-Length": Buffer.byteLength(html),
    "X-Content-Type-Options": "nosniff",
  });
  response.end(html);
  return true;
}

/**
 * Fallback for a missing public recipe when the app shell isn't built. Normally the shell is served
 * with a 404 and the app shows its own "This recipe isn't available" screen (DESIGN.md 4.13).
 * Colors are the DESIGN.md 2.1 tokens, light and dark.
 */
function notFoundPage(origin, language) {
  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow">
    <title>${escapeHtml(text(language, "public.notFound.pageTitle"))}</title>
    <style>
      :root { color-scheme: light dark; --bg: #F2F2F7; --label: #000000; --label-2: #6C6C70; --tint-text: #C93400; --on-tint: #FFFFFF; }
      @media (prefers-color-scheme: dark) { :root { --bg: #000000; --label: #FFFFFF; --label-2: #AEAEB2; --tint-text: #FF9F0A; --on-tint: #000000; } }
      body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--label);
        font-family: -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, sans-serif; text-align: center; }
      h1 { margin: 0 0 8px; font-size: 1.375rem; line-height: 1.75rem; font-weight: 700; }
      p { margin: 0 0 20px; color: var(--label-2); font-size: 0.9375rem; line-height: 1.25rem; }
      a { display: inline-flex; align-items: center; min-height: 50px; padding: 0 20px; border-radius: 999px; background: var(--tint-text);
        color: var(--on-tint); font-weight: 600; text-decoration: none; }
    </style>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(text(language, "public.unavailable.title"))}</h1>
      <p>${escapeHtml(text(language, "public.unavailable.message"))}</p>
      <a href="${escapeHtml(origin)}/">${escapeHtml(text(language, "public.openApp"))}</a>
    </main>
  </body>
</html>`;
}

export function createPublicPageHandler({ store, distDir, now = () => Date.now() }) {
  const indexPath = resolve(distDir, "index.html");

  function shell() {
    if (!existsSync(indexPath)) return null;
    return readFileSync(indexPath, "utf8");
  }

  return function handlePublicPage(request, response, pathname) {
    if (request.method !== "GET" && request.method !== "HEAD") return false;

    const recipeMatch = pathname.match(/^\/r\/([^/]+)\/?$/);
    if (recipeMatch) {
      const html = shell();
      const recipe = store.public.getPublicRecipe(recipeMatch[1]);
      if (!recipe) {
        const language = pageLanguage(request);
        if (!html) return sendHtml(response, 404, notFoundPage(publicOrigin(request), language));
        // The app renders its own "not available" screen, in the current design.
        return sendHtml(
          response,
          404,
          withMeta(html, {
            title: text(language, "public.notFound.pageTitle"),
            description: text(language, "public.unavailable.title"),
            image: null,
            url: `${publicOrigin(request)}${pathname}`,
            noindex: true,
          }),
        );
      }
      if (!html) return false;
      const origin = publicOrigin(request);
      const url = `${origin}/r/${recipe.id}`;
      const description = truncate(
        recipe.description ||
          `${recipe.title} — a family recipe shared on Recipetor.${
            recipe.sourceCredit ? ` Source: ${recipe.sourceCredit}` : ""
          }`,
        200,
      );
      const image = recipe.imageUrl
        ? recipe.imageUrl.startsWith("http")
          ? recipe.imageUrl
          : `${origin}${recipe.imageUrl}`
        : null;
      const jsonLd = {
        "@context": "https://schema.org",
        "@type": "Recipe",
        name: recipe.title,
        description: recipe.description || undefined,
        recipeCategory: recipe.category || undefined,
        recipeCuisine: recipe.cuisine || undefined,
        prepTime: recipe.prepTimeMinutes ? `PT${recipe.prepTimeMinutes}M` : undefined,
        recipeYield: recipe.baseServings ? String(recipe.baseServings) : undefined,
        image: image || undefined,
        recipeIngredient: Array.isArray(recipe.ingredients)
          ? recipe.ingredients.map((item) =>
              [item.amount, item.unit, item.name].filter(Boolean).join(" ").trim(),
            )
          : undefined,
        recipeInstructions: Array.isArray(recipe.steps)
          ? recipe.steps.map((step) => ({ "@type": "HowToStep", text: step }))
          : undefined,
        url,
        isAccessibleForFree: true,
      };
      return sendHtml(
        response,
        200,
        withMeta(html, {
          title: `${recipe.title} · Recipetor`,
          description,
          image,
          url,
          jsonLd,
        }),
      );
    }

    if (/^\/(join|classes)(\/|$)/.test(pathname)) {
      const html = shell();
      if (!html) return false;
      return sendHtml(
        response,
        200,
        withMeta(html, {
          title: "Recipetor",
          description: text(pageLanguage(request), "public.classMeta"),
          image: null,
          url: `${publicOrigin(request)}${pathname}`,
          noindex: true,
        }),
      );
    }

    return false;
  };
}
