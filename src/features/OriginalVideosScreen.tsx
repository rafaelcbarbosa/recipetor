import type { CSSProperties } from "react";
import { Icon, PushedNavBar, Section } from "../ui";
import { pluralize, recipeSources, shortDate, shortenUrl, videoSourceLabel, type Recipe } from "../lib/recipe";

/**
 * Original videos (DESIGN.md 4.2.1): the posts and videos a recipe was found in, pushed from Recipe
 * detail. Each row is a plain link, which iOS and Android hand to the Instagram, Facebook or other
 * app when it is installed. Only the first one has a picture: the recipe's photo comes from it.
 */
export function OriginalVideosScreen({ recipe, onBack }: { recipe: Recipe; onBack: () => void }) {
  const sources = recipeSources(recipe);
  const addedBy = recipe.addedBy ? ` and added by ${recipe.addedBy}` : "";
  return (
    <div className="original-videos ui-root">
      <PushedNavBar title="Original videos" onBack={onBack} backLabel="Recipe" />
      <p className="original-videos-intro">
        {recipe.title} was found in {sources.length} {pluralize(sources.length, "video")}
        {addedBy}. Tap {sources.length === 1 ? "it" : "one"} to watch it in the app it came from.
      </p>
      <Section footer="Opens in Instagram, Facebook or whichever app the video came from. Recipetor keeps only the link and the recipe it found.">
        {sources.map((url, index) => {
          const image = index === 0 ? recipe.imageUrl : null;
          const added = shortDate(recipe.sourceAddedAt?.[index]);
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
                  <span className="ui-row-subtitle">{[videoSourceLabel(url), added && `added ${added}`].filter(Boolean).join(" · ")}</span>
                  {index === 0 && sources.length > 1 && <span className="original-video-first">First found</span>}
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
