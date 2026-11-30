import { Icon } from "./Icon";

/** Thumbnail with a soup placeholder (DESIGN.md 3.13). */
export function Thumb({ src, size = 60, alt = "" }: { src?: string | null; size?: number; alt?: string }) {
  return (
    <span className="ui-thumb" style={{ width: size, height: size }}>
      {src ? <img src={src} alt={alt} loading="lazy" /> : <Icon name="soup" size={24} />}
    </span>
  );
}

/** Full-bleed recipe hero under a transparent nav bar. */
export function RecipeHero({ src, alt = "" }: { src?: string | null; alt?: string }) {
  return (
    <div className={`ui-hero${src ? "" : " is-empty"}`}>
      {src ? <img src={src} alt={alt} /> : <Icon name="soup" size={48} />}
    </div>
  );
}
