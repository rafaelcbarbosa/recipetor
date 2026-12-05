import type { CSSProperties } from "react";
import { Icon, PushedNavBar, Section } from "../ui";
import { instagramPostKind, pluralize, recipeSources, shortenUrl, type Recipe } from "../lib/recipe";

/**
 * Instagram posts (DESIGN.md 4.2.1): the posts a recipe was found in, pushed from Recipe detail.
 * Each row is a plain link, which iOS and Android hand to the Instagram app when it is installed.
 * Only the first post has a picture: the recipe's photo comes from it.
 */
export function InstagramPostsScreen({ recipe, onBack }: { recipe: Recipe; onBack: () => void }) {
  const sources = recipeSources(recipe);
  return (
    <div className="instagram-posts ui-root">
      <PushedNavBar title="Instagram posts" onBack={onBack} backLabel="Recipe" />
      <p className="instagram-posts-intro">
        {recipe.title} was found in {sources.length} {pluralize(sources.length, "post")}. Tap one to watch it in Instagram.
      </p>
      <Section footer="Opens in the Instagram app. Recipetor keeps only the link and the recipe it found.">
        {sources.map((url, index) => {
          const image = index === 0 ? recipe.imageUrl : null;
          return (
            <li className="ui-row-item" key={url} style={{ "--sep-start": "92px" } as CSSProperties}>
              <a className="ui-row ui-press instagram-post" href={url} target="_blank" rel="noreferrer noopener">
                <span className="instagram-post-thumb" aria-hidden="true">
                  {image ? <img src={image} alt="" loading="lazy" /> : null}
                  <span className="instagram-post-play">
                    <Icon name="play" size={16} filled />
                  </span>
                </span>
                <span className="ui-row-text">
                  <span className="ui-row-title is-headline instagram-post-url">{shortenUrl(url)}</span>
                  <span className="ui-row-subtitle">{instagramPostKind(url)}</span>
                  {index === 0 && sources.length > 1 && <span className="instagram-post-first">First found</span>}
                </span>
                <span className="ui-row-trailing">
                  <Icon name="external-link" size={20} className="instagram-post-out" />
                </span>
              </a>
            </li>
          );
        })}
      </Section>
    </div>
  );
}
