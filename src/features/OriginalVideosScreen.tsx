import type { CSSProperties } from "react";
import { Icon, PushedNavBar, Section } from "../ui";
import { addedByName, recipeSources, shortDate, shortenUrl, videoSourceLabel, type Recipe } from "../lib/recipe";
import { localizeRecipe } from "../lib/language";
import { useT } from "../lib/i18n";

/**
 * Original videos (DESIGN.md 4.2.1): the posts and videos a recipe was found in, pushed from Recipe
 * detail. Each row is a plain link, which iOS and Android hand to the Instagram, Facebook or other
 * app when it is installed. Only the first one has a picture: the recipe's photo comes from it.
 */
export function OriginalVideosScreen({ recipe, onBack }: { recipe: Recipe; onBack: () => void }) {
  const t = useT();
  const sources = recipeSources(recipe);
  const title = localizeRecipe(recipe, t.language).recipe.title;
  return (
    <div className="original-videos ui-root">
      <PushedNavBar title={t("videos.title")} onBack={onBack} backLabel={t("screen.recipe")} />
      <p className="original-videos-intro">
        {t("videos.intro", { title, count: sources.length })}
      </p>
      <Section footer={t("videos.footer")}>
        {sources.map((url, index) => {
          const image = index === 0 ? recipe.imageUrl : null;
          const added = shortDate(recipe.sourceAddedAt?.[index]);
          // Who added this video (DESIGN.md 4.2.1); rows are in the order the videos were added.
          const adder = recipe.sourceAddedBy?.[index] ?? null;
          return (
            <li className="ui-row-item" key={url} style={{ "--sep-start": "92px" } as CSSProperties}>
              <a className="ui-row ui-press original-video" href={url} target="_blank" rel="noreferrer noopener">
                <span className="original-video-thumb" aria-hidden="true">
                  {image ? <img src={image} alt="" loading="lazy" /> : null}
                  <span className="original-video-play">
                    <Icon name="play" size={16} filled />
                  </span>
                </span>
                <span className="ui-row-text">
                  <span className="ui-row-title is-headline original-video-url">{shortenUrl(url)}</span>
                  <span className="ui-row-subtitle">{videoSourceLabel(url)}</span>
                  {(adder || added) && (
                    <span className="ui-row-subtitle">
                      {adder
                        ? added
                          ? t("videos.addedByOn", { name: addedByName(adder), date: added })
                          : t("videos.addedBy", { name: addedByName(adder) })
                        : t("videos.addedOn", { date: added })}
                    </span>
                  )}
                  {index === 0 && sources.length > 1 && <span className="original-video-first">{t("videos.firstFound")}</span>}
                </span>
                <span className="ui-row-trailing">
                  <Icon name="external-link" size={20} className="original-video-out" />
                </span>
              </a>
            </li>
          );
        })}
      </Section>
    </div>
  );
}
