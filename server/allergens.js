// Allergen tags worked out from ingredient names (English and Portuguese).
// Used for new recipes that arrive without allergen tags and for a one-off backfill.
// It is a helper for filtering, not a medical guarantee: it errs towards tagging.

import { ALLERGENS } from "../shared/recipe-filter.js";

export { ALLERGENS };

// Keywords are matched as whole words (an optional plural "s"/"es" is allowed) on lower-case
// text without accents. Exclusions are removed from the text before that allergen is checked.
const RULES = {
  Dairy: {
    words: [
      "milk", "cheese", "butter", "buttermilk", "cream", "yogurt", "yoghurt", "ghee", "whey", "parmesan",
      "mozzarella", "ricotta", "feta", "mascarpone", "cheddar", "gouda", "brie", "halloumi", "paneer", "kefir",
      "creme fraiche", "leite", "queijo", "manteiga", "creme de leite", "nata", "iogurte", "requeijao",
      "parmesao", "mucarela", "mussarela", "ricota", "catupiry", "leite condensado",
    ],
    except: [
      "coconut milk", "coconut cream", "almond milk", "oat milk", "soy milk", "soya milk", "rice milk",
      "cashew milk", "peanut butter", "almond butter", "cashew butter", "nut butter", "cocoa butter",
      "cream of tartar", "leite de coco", "creme de coco", "leite de amendoas", "leite de aveia",
      "leite de soja", "manteiga de amendoim", "manteiga de cacau", "dairy-free", "dairy free",
      "vegan butter", "vegan cheese", "plant-based", "sem lactose", "butter bean",
    ],
  },
  Eggs: {
    words: ["egg", "yolk", "egg white", "mayonnaise", "mayo", "meringue", "aioli", "ovo", "gema", "clara", "maionese"],
    except: ["eggplant", "egg-free", "eggless", "vegan mayo", "vegan mayonnaise"],
  },
  Gluten: {
    words: [
      "flour", "wheat", "bread", "breadcrumb", "panko", "pasta", "spaghetti", "penne", "fusilli", "linguine",
      "fettuccine", "lasagna", "lasagne", "macaroni", "noodle", "couscous", "barley", "rye", "semolina",
      "bulgur", "farro", "seitan", "tortilla", "pita", "soy sauce", "beer", "croissant", "puff pastry",
      "farinha de trigo", "trigo", "pao", "farinha de rosca", "macarrao", "massa folhada", "cevada",
      "centeio", "semolina", "shoyu",
    ],
    except: [
      "rice flour", "almond flour", "coconut flour", "corn flour", "cornflour", "chickpea flour", "cassava flour",
      "tapioca flour", "oat flour", "buckwheat flour", "potato flour", "peanut flour", "hazelnut flour",
      "cashew flour", "flaxseed flour", "quinoa flour", "sorghum flour", "teff flour", "millet flour",
      "arrowroot flour", "banana flour", "lupin flour", "gluten-free", "gluten free",
      "rice noodle", "rice noodles", "corn tortilla", "corn tortillas", "rice pasta", "pao de queijo",
      "sem gluten", "gluten-free soy sauce", "tamari", "trigo sarraceno",
    ],
  },
  Nuts: {
    words: [
      "almond", "walnut", "pecan", "cashew", "pistachio", "hazelnut", "macadamia", "brazil nut", "pine nut",
      "praline", "nutella", "marzipan", "amendoa", "noz", "nozes", "castanha", "pistache", "avela", "macadamia",
    ],
    except: ["nut-free", "nut free", "noz moscada"],
  },
  Peanuts: { words: ["peanut", "amendoim", "pacoca"], except: ["peanut-free"] },
  Soy: {
    words: ["soy", "soya", "tofu", "edamame", "miso", "tempeh", "soy sauce", "shoyu", "soja", "misso", "tamari"],
    except: ["soy-free", "soy free"],
  },
  Fish: {
    words: [
      "fish", "salmon", "tuna", "cod", "anchovy", "anchovies", "sardine", "tilapia", "trout", "halibut",
      "haddock", "mackerel", "fish sauce", "bacalhau", "peixe", "salmao", "atum", "sardinha", "anchova",
      "merluza", "pescada", "truta", "badejo",
    ],
    except: [],
  },
  Shellfish: {
    words: [
      "shrimp", "prawn", "crab", "lobster", "mussel", "clam", "oyster", "scallop", "squid", "octopus",
      "calamari", "crayfish", "camarao", "camaroes", "caranguejo", "siri", "lagosta", "mexilhao", "marisco",
      "ostra", "lula", "polvo", "vieira",
    ],
    except: [],
  },
  Sesame: { words: ["sesame", "tahini", "tahine", "gergelim"], except: [] },
};

function plain(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");

const COMPILED = Object.entries(RULES).map(([tag, rule]) => ({
  tag,
  match: new RegExp(`\\b(?:${rule.words.map(escape).join("|")})(?:s|es)?\\b`),
  except: rule.except.length ? new RegExp(`\\b(?:${rule.except.map(escape).join("|")})\\b`, "g") : null,
}));

/** Allergen tags for a list of ingredients ({ name } objects or strings), in ALLERGENS order. */
export function detectAllergens(ingredients) {
  const names = (Array.isArray(ingredients) ? ingredients : [])
    .map((item) => plain(typeof item === "string" ? item : item?.name))
    .filter(Boolean);
  const found = new Set();
  for (const name of names) {
    for (const rule of COMPILED) {
      const text = rule.except ? name.replace(rule.except, " ") : name;
      if (rule.match.test(text)) found.add(rule.tag);
    }
  }
  return ALLERGENS.filter((tag) => found.has(tag));
}

/** Keeps known allergen tags (case-insensitive), in ALLERGENS order; anything else becomes []. */
export function normalizeAllergenTags(value) {
  if (!Array.isArray(value)) return [];
  const wanted = new Set(value.filter((item) => typeof item === "string").map((item) => item.trim().toLowerCase()));
  return ALLERGENS.filter((tag) => wanted.has(tag.toLowerCase()));
}

/** Tags a new recipe should be saved with: the ones it came with, or else the detected ones. */
export function resolveAllergens(recipe) {
  const given = normalizeAllergenTags(recipe?.allergenTags);
  return given.length ? given : detectAllergens(recipe?.ingredients);
}
