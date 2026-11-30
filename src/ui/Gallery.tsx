import { useState } from "react";
import {
  AddTagChip,
  Alert,
  Avatar,
  Button,
  ButtonStack,
  ChipRow,
  ConnectionBanner,
  EmptyState,
  FilterChip,
  LargeTitleHeader,
  MultilineRow,
  PickerRow,
  PositionBadge,
  ProgressBar,
  PushedNavBar,
  RecipeHero,
  RecipeRow,
  Row,
  SearchField,
  Section,
  Segmented,
  Sheet,
  SkeletonRows,
  Spinner,
  StepProgress,
  Stepper,
  SwitchRow,
  TabBar,
  TabBarSpacer,
  TagChip,
  TextRow,
  Toast,
  ToolbarButton,
  ToolbarGroup,
  YouChip,
} from "./index";

/**
 * Developer gallery of the design v2 building blocks (DESIGN.md section 3).
 * Open with #/ui on any page. Not linked from the app; no data is loaded or saved.
 */
export default function Gallery() {
  const [pushed, setPushed] = useState(false);
  const [query, setQuery] = useState("");
  const [segment, setSegment] = useState<"all" | "favorites">("all");
  const [meal, setMeal] = useState<string[]>([]);
  const [cuisine, setCuisine] = useState<string[]>(["Italian"]);
  const [fav, setFav] = useState(true);
  const [sheet, setSheet] = useState<"medium" | "large" | null>(null);
  const [alert, setAlert] = useState(false);
  const [toast, setToast] = useState(false);
  const [banner, setBanner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [category, setCategory] = useState("Dinner");
  const [approve, setApprove] = useState(true);
  const [servings, setServings] = useState(4);
  const [step, setStep] = useState(1);
  const [tab, setTab] = useState("library");

  return (
    <div className="ui-root" style={{ minHeight: "100dvh", background: "var(--bg)", maxWidth: 600, margin: "0 auto" }}>
      {pushed ? (
        <PushedNavBar
          title="Creamy tomato pasta with a long name"
          onBack={() => setPushed(false)}
          trailing={
            <ToolbarGroup>
              <ToolbarButton bare icon="heart" label="Favorite" />
              <ToolbarButton bare icon="share" label="Share" />
            </ToolbarGroup>
          }
        />
      ) : (
        <LargeTitleHeader
          title="Components"
          trailing={
            <>
              <ToolbarGroup>
                <ToolbarButton bare icon="list-checks" label="Queue" badge={3} />
                <ToolbarButton bare icon="plus" label="Add recipe" onClick={() => setSheet("large")} />
              </ToolbarGroup>
              <button type="button" className="ui-toolbar-btn ui-press" aria-label="Account">
                <Avatar name="Coxinha" />
              </button>
            </>
          }
        />
      )}

      <SearchField value={query} onChange={setQuery} placeholder="Search recipes or ingredients" />
      <div style={{ padding: "12px 16px" }}>
        <Segmented
          label="Show"
          value={segment}
          onChange={setSegment}
          options={[
            { value: "all", label: "All" },
            { value: "favorites", label: "Favorites" },
          ]}
        />
      </div>
      <ChipRow>
        <FilterChip label="Meal" options={["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"]} selected={meal} onChange={setMeal} />
        <FilterChip label="Cuisine" options={["American", "French", "Italian", "Mediterranean"]} selected={cuisine} onChange={setCuisine} />
        <FilterChip label="Diet" options={["Vegan", "Vegetarian", "Gluten-free", "Low-carb"]} selected={[]} onChange={() => undefined} />
        <FilterChip label="Allergens" options={["Dairy", "Eggs", "Nuts"]} selected={[]} onChange={() => undefined} />
      </ChipRow>

      <div style={{ height: 16 }} />
      <Section header="4 recipes">
        <RecipeRow
          title="Creamy tomato pasta"
          meta="Italian · Dinner · 30 min"
          rating={4.6}
          ratingCount={128}
          favorite={fav}
          onOpen={() => setPushed(true)}
          onToggleFavorite={() => setFav((v) => !v)}
        />
        <RecipeRow
          title="Crispy chickpea salad with a title long enough to wrap onto two lines"
          meta="Mediterranean · Lunch · 15 min"
          rating={4.2}
          ratingCount={36}
          favorite={false}
          onOpen={() => setPushed(true)}
          onToggleFavorite={() => undefined}
        />
        <RecipeRow
          title="Berry French toast"
          meta="French · Breakfast · 25 min"
          onOpen={() => setPushed(true)}
          trailing={<Button kind="tinted" small>Save</Button>}
        />
      </Section>

      <Section header="Rows" footer="Navigating rows show a chevron; action rows do not.">
        <Row icon="clock" title="History" chevron onClick={() => setPushed(true)} />
        <Row icon="bell" title="Notifications" trailing="3" chevron onClick={() => undefined} />
        <Row title="instagram.com/p/D2kQ…" subtitle="Waiting · position 2" headline leading={<Spinner />} trailing={<YouChip />} />
        <Row title="Found in 3 Instagram posts" chevron onClick={() => undefined} />
      </Section>

      <Section>
        <Row title="Delete recipe" destructive centered onClick={() => setAlert(true)} />
      </Section>

      <Section header="Buttons">
        <li style={{ padding: 16 }}>
          <ButtonStack>
            <Button block busy={busy} onClick={() => { setBusy(true); window.setTimeout(() => setBusy(false), 1500); }}>
              Add to queue
            </Button>
            <Button kind="tinted" block>Create account</Button>
            <Button kind="gray" block>Cancel</Button>
            <Button block disabled>Disabled</Button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <Button small>Approve</Button>
              <Button kind="tinted" small>Enter manually</Button>
              <Button kind="gray" small>Decline</Button>
              <Button kind="text">Add ingredient</Button>
              <Button kind="text" main>Done</Button>
              <Button kind="text" destructive>Sign out</Button>
            </div>
          </ButtonStack>
        </li>
      </Section>

      <Section header="Form" footer={title.length > 0 && title.length < 3 ? "Title needs at least 3 characters." : "Fields live inside grouped rows."} error={title.length > 0 && title.length < 3}>
        <TextRow label="Title" value={title} onChange={setTitle} placeholder="Required" maxLength={150} enterKeyHint="next" error={title.length > 0 && title.length < 3} />
        <PickerRow label="Category" value={category} options={["Breakfast", "Lunch", "Dinner", "Dessert", "Snack", "Other"]} onChange={setCategory} />
        <SwitchRow label="Approve new families" checked={approve} onChange={setApprove} />
        <Row title="Servings" trailing={<><span>{servings}</span><Stepper label="servings" value={servings} onChange={setServings} /></>} />
        <MultilineRow label="Description" value={notes} onChange={setNotes} placeholder="Description" maxLength={500} />
      </Section>

      <Section header="Feedback">
        <li style={{ padding: 16, display: "grid", gap: 16 }}>
          <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
            <Spinner />
            <Spinner size={32} />
            <PositionBadge position={2} />
            <YouChip />
          </div>
          <ProgressBar value={43} label="Transcribing audio" />
          <StepProgress steps={["Queued", "Fetching", "Extracting", "Saving"]} current={step} />
          <ButtonStack>
            <Button kind="gray" small onClick={() => setStep((s) => (s + 1) % 4)}>Next stage</Button>
            <Button kind="gray" small onClick={() => setToast(true)}>Show toast</Button>
            <Button kind="gray" small onClick={() => setBanner((b) => !b)}>Toggle connection banner</Button>
            <Button kind="gray" small onClick={() => setSheet("medium")}>Open medium sheet</Button>
          </ButtonStack>
        </li>
      </Section>

      <Section header="Tags">
        <li style={{ padding: 16 }} className="ui-tags">
          <TagChip meal>Dinner</TagChip>
          <TagChip>Italian</TagChip>
          <TagChip>Vegetarian</TagChip>
          <AddTagChip onClick={() => setSheet("medium")} />
        </li>
      </Section>

      <h2 className="ui-section-header" style={{ margin: "0 16px 8px" }}>Recipe hero</h2>
      <RecipeHero />

      <div style={{ height: 32 }} />
      <h2 className="ui-section-header" style={{ margin: "0 16px 8px" }}>Loading</h2>
      <div style={{ margin: "0 16px 32px" }}>
        <SkeletonRows count={3} />
      </div>

      <EmptyState
        icon="soup"
        title="No recipes yet"
        message="Tap + to add one from an Instagram link."
        actions={<Button>Add recipe</Button>}
      />

      <TabBarSpacer />
      {!pushed && (
        <TabBar
          current={tab}
          onSelect={(id, e) => {
            e.preventDefault();
            setTab(id);
          }}
          tabs={[
            { id: "library", label: "Library", icon: "book-open", href: "#/ui" },
            { id: "discover", label: "Discover", icon: "compass", href: "#/ui" },
            { id: "classes", label: "Classes", icon: "users", href: "#/ui", badge: 2 },
          ]}
        />
      )}

      {sheet && (
        <Sheet
          title={sheet === "large" ? "Add Recipe" : "Add Tag"}
          detent={sheet}
          grouped
          onClose={() => setSheet(null)}
          onConfirm={sheet === "medium" ? () => setSheet(null) : undefined}
          footer={sheet === "large" ? <Button block onClick={() => setSheet(null)}>Add to queue</Button> : undefined}
        >
          <Section footer="Public Instagram posts and reels. We'll turn it into a recipe you can cook.">
            <TextRow label="Link" type="url" value="" onChange={() => undefined} placeholder="Paste an Instagram link" inputMode="url" />
          </Section>
        </Sheet>
      )}
      {alert && (
        <Alert
          title="Delete recipe?"
          message="This removes it for everyone. You can't undo this."
          onDismiss={() => setAlert(false)}
          actions={[
            { label: "Cancel", kind: "gray", onClick: () => setAlert(false) },
            { label: "Delete", kind: "danger", onClick: () => setAlert(false) },
          ]}
        />
      )}
      {toast && <Toast onClose={() => setToast(false)}>Recipe ready: Carbonara</Toast>}
      {banner && <ConnectionBanner />}
    </div>
  );
}
