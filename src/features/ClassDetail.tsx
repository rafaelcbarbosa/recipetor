import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import {
  apiFetch,
  uploadImage,
  type Child,
  type ClassMember,
  type ClassPost,
  type ClassSummary,
  type CookAlong,
  type JoinRequest,
} from "../lib/api";
import { compressPhoto } from "../lib/photo";
import {
  Button,
  ButtonStack,
  confirmAlert,
  EmptyState,
  Icon,
  Menu,
  MultilineRow,
  PickerRow,
  PushedNavBar,
  Row,
  Section,
  Segmented,
  Sheet,
  SkeletonRows,
  SwitchRow,
  TextRow,
  Thumb,
  ToolbarButton,
  YouChip,
} from "../ui";

type Detail = {
  class: ClassSummary;
  membership: { status: string; role: string } | null;
  pending: boolean;
  unread?: number;
};

type RecipeOption = {
  id: string;
  title: string;
  imageUrl: string | null;
  visibility: "private" | "class" | "public";
  canEdit?: boolean;
};

type Tab = "cook-alongs" | "gallery" | "families";

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/** Class detail (DESIGN.md 4.11), pushed from Classes. */
export function ClassDetailScreen({
  classId,
  token,
  onBack,
  onOpenRecipe,
  onOpenLibrary,
}: {
  classId: string;
  token: string | null;
  onBack: () => void;
  onOpenRecipe: (recipeId: string) => void;
  onOpenLibrary: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("cook-alongs");
  const [cookAlongs, setCookAlongs] = useState<CookAlong[]>([]);
  const [gallery, setGallery] = useState<ClassPost[]>([]);
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [activeCookAlong, setActiveCookAlong] = useState<CookAlong | null>(null);
  const [presentAt, setPresentAt] = useState<number | null>(null);
  const [showCookbook, setShowCookbook] = useState(false);
  const [showPost, setShowPost] = useState(false);
  const [showCookAlongForm, setShowCookAlongForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<HTMLSpanElement>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Detail>(`/api/classes/${classId}`, { token });
      setDetail(data);
      setError("");
    } catch (err) {
      setError(errorText(err, "Couldn't open that class."));
    } finally {
      setLoading(false);
    }
  }, [classId, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const isAdmin = detail?.class?.role === "admin";

  const loadTab = useCallback(async () => {
    if (!detail?.class || detail.pending) return;
    try {
      if (tab === "cook-alongs") {
        const data = await apiFetch<{ cookAlongs: CookAlong[] }>(`/api/classes/${classId}/cook-alongs`, { token });
        setCookAlongs(data.cookAlongs);
      } else if (tab === "gallery") {
        const data = await apiFetch<{ posts: ClassPost[] }>(`/api/classes/${classId}/gallery`, { token });
        setGallery(data.posts);
      } else {
        const data = await apiFetch<{ members: ClassMember[] }>(`/api/classes/${classId}/members`, { token });
        setMembers(data.members);
        if (isAdmin) {
          const req = await apiFetch<{ requests: JoinRequest[] }>(`/api/classes/${classId}/requests`, { token });
          setRequests(req.requests);
        }
      }
    } catch (err) {
      setError(errorText(err, "Couldn't load that."));
    }
  }, [classId, detail, isAdmin, tab, token]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  async function refreshAfterChange() {
    await load();
    await loadTab();
  }

  async function cancelRequest() {
    const { ok } = await confirmAlert({
      title: "Cancel your request?",
      message: "You can ask to join again later with the same code.",
      confirmLabel: "Cancel request",
      cancelLabel: "Keep it",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${classId}/cancel-request`, { method: "POST", token });
      onBack();
    } catch (err) {
      setError(errorText(err, "Couldn't cancel that request."));
    }
  }

  async function leave() {
    const { ok } = await confirmAlert({
      title: "Leave this class?",
      message: "Your child's posts will be hidden from the class.",
      confirmLabel: "Leave",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${classId}/leave`, { method: "POST", token });
      onBack();
    } catch (err) {
      setError(errorText(err, "Couldn't leave the class."));
    }
  }

  async function shareCode(current: ClassSummary) {
    const link = current.joinLink ?? (current.joinCode ? `${window.location.origin}/join/${current.joinCode}` : "");
    if (!link) return;
    try {
      if (navigator.share) await navigator.share({ title: current.name, text: `Join ${current.name} on Recipetor`, url: link });
      else await navigator.clipboard.writeText(link);
    } catch {
      // Share sheet dismissed.
    }
  }

  if (loading || !detail?.class) {
    return (
      <div className="class-detail ui-root">
        <PushedNavBar title="Class" onBack={onBack} />
        {loading ? (
          <div className="class-loading">
            <SkeletonRows count={3} />
          </div>
        ) : (
          <EmptyState icon="users" title="This class isn't available" message={error || "You may have left it, or the link is wrong."} />
        )}
      </div>
    );
  }

  const current = detail.class;
  const children = current.children ?? [];

  if (detail.pending) {
    return (
      <div className="class-detail ui-root">
        <PushedNavBar title={current.name} onBack={onBack} />
        <EmptyState
          icon="clock"
          title="Waiting for approval"
          message="The class admin will let you in soon. You'll get an email when you're approved."
          actions={
            <>
              <Button kind="gray" onClick={() => void load()}>
                Check again
              </Button>
              <Button kind="text" destructive onClick={() => void cancelRequest()}>
                Cancel request
              </Button>
            </>
          }
        />
        {children.length > 0 && (
          <Section header="Your request" footer={error || undefined} error={Boolean(error)}>
            <Row title={children.length === 1 ? "Child" : "Children"} trailing={children.map((child) => child.displayName).join(", ")} />
          </Section>
        )}
      </div>
    );
  }

  const canShareCode = Boolean(current.joinLink || current.joinCode);
  const menuItems = [
    ...(canShareCode ? [{ value: "share", label: "Share code" }] : []),
    { value: "cookbook", label: "Class cookbook" },
    { value: "library", label: "Your recipes" },
    { value: "leave", label: "Leave class", destructive: true, groupStart: true },
  ];

  return (
    <div className="class-detail ui-root">
      <PushedNavBar
        title={current.name}
        onBack={onBack}
        trailing={
          <>
            {isAdmin && <ToolbarButton icon="settings" label="Class settings" onClick={() => setShowSettings(true)} />}
            <span ref={moreRef} className="ui-menu-anchor">
              <ToolbarButton icon="ellipsis" label="More" onClick={() => setMenuOpen((open) => !open)} />
            </span>
          </>
        }
      />
      {menuOpen && moreRef.current && (
        <Menu
          anchor={moreRef.current}
          label="Class"
          items={menuItems}
          onSelect={(value) => {
            setMenuOpen(false);
            if (value === "share") void shareCode(current);
            else if (value === "cookbook") setShowCookbook(true);
            else if (value === "library") onOpenLibrary();
            else if (value === "leave") void leave();
          }}
          onClose={() => setMenuOpen(false)}
        />
      )}

      <p className="class-subtitle">
        {current.memberCount} {current.memberCount === 1 ? "family" : "families"}
        {current.archived ? " · Archived: you can still read the cookbook and gallery" : ""}
      </p>

      <div className="class-tabs">
        <Segmented
          label="Class sections"
          role="tablist"
          value={tab}
          onChange={setTab}
          options={[
            { value: "cook-alongs", label: "Cook-Alongs" },
            { value: "gallery", label: "Gallery" },
            { value: "families", label: isAdmin && current.pendingApprovals > 0 ? `Families (${current.pendingApprovals})` : "Families" },
          ]}
        />
      </div>

      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}

      {tab === "cook-alongs" && (
        <>
          {!current.archived && (
            <div className="class-actions">
              <ButtonStack>
                {isAdmin && (
                  <Button block icon="plus" onClick={() => setShowCookAlongForm(true)}>
                    New Cook-Along
                  </Button>
                )}
                <Button kind={isAdmin ? "tinted" : "filled"} block icon="camera" onClick={() => setShowPost(true)}>
                  Share a cook
                </Button>
              </ButtonStack>
            </div>
          )}
          {cookAlongs.length === 0 ? (
            <EmptyState
              icon="chef-hat"
              title="No Cook-Alongs yet"
              message={isAdmin ? "Start one so families know what to cook this week." : "Your class admin will start one soon."}
            />
          ) : (
            <Section>
              {cookAlongs.map((item) => (
                <Row
                  key={item.id}
                  headline
                  title={item.title}
                  subtitle={`${item.status === "open" ? "Open" : "Closed"}${item.dueDate ? ` · due ${item.dueDate}` : ""}`}
                  trailing={`${item.postCount} ${item.postCount === 1 ? "cook" : "cooks"}`}
                  chevron
                  onClick={() => setActiveCookAlong(item)}
                />
              ))}
            </Section>
          )}
        </>
      )}

      {tab === "gallery" && (
        <>
          <div className="class-actions is-row">
            <Button kind="gray" small icon="book-open" onClick={() => setShowCookbook(true)}>
              Class cookbook
            </Button>
            {gallery.some((post) => !post.hidden) && (
              <Button kind="gray" small onClick={() => setPresentAt(0)}>
                Present
              </Button>
            )}
          </div>
          {gallery.length === 0 ? (
            <EmptyState icon="camera" title="The gallery is empty" message="Photos shared in Cook-Alongs show up here for the whole class." />
          ) : (
            <div className="class-gallery">
              {gallery.map((post, index) => (
                <button
                  key={post.id}
                  type="button"
                  className={`class-gallery-item ui-press${post.hidden ? " is-hidden" : ""}`}
                  aria-label={`${post.childName}: ${post.recipeTitle}${post.hidden ? " (hidden)" : ""}`}
                  onClick={() => setPresentAt(index)}
                >
                  {post.photoUrl ? <img src={post.photoUrl} alt="" loading="lazy" /> : <Icon name="utensils" size={24} />}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "families" && (
        <FamiliesTab
          classId={classId}
          token={token}
          isAdmin={isAdmin}
          members={members}
          requests={requests}
          children={children}
          onChanged={refreshAfterChange}
          onError={setError}
        />
      )}

      {activeCookAlong && (
        <CookAlongSheet
          cookAlong={activeCookAlong}
          token={token}
          children={children}
          isAdmin={isAdmin}
          onOpenRecipe={onOpenRecipe}
          onClose={() => {
            setActiveCookAlong(null);
            void loadTab();
          }}
        />
      )}

      {showPost && (
        <PostSheet
          cookAlong={cookAlongs.find((item) => item.status === "open") ?? null}
          cookAlongs={cookAlongs}
          children={children}
          token={token}
          onClose={() => setShowPost(false)}
          onPosted={() => {
            setShowPost(false);
            setTab("gallery");
            void loadTab();
          }}
        />
      )}

      {showCookAlongForm && (
        <CookAlongForm
          classId={classId}
          token={token}
          onClose={() => setShowCookAlongForm(false)}
          onCreated={() => {
            setShowCookAlongForm(false);
            void loadTab();
          }}
        />
      )}

      {showSettings && isAdmin && (
        <SettingsSheet
          current={current}
          token={token}
          onChanged={refreshAfterChange}
          onClose={() => setShowSettings(false)}
          onLeft={onBack}
        />
      )}

      {presentAt !== null && (
        <PresentationMode
          posts={isAdmin ? gallery : gallery.filter((post) => !post.hidden)}
          start={presentAt}
          isAdmin={isAdmin}
          token={token}
          onOpenRecipe={(recipeId) => {
            setPresentAt(null);
            onOpenRecipe(recipeId);
          }}
          onChanged={loadTab}
          onClose={() => setPresentAt(null)}
        />
      )}

      {showCookbook && <CookbookView classId={classId} token={token} onClose={() => setShowCookbook(false)} />}
    </div>
  );
}

/* ---------------- Cook-Along ---------------- */

function CookAlongSheet({
  cookAlong,
  token,
  children,
  isAdmin,
  onOpenRecipe,
  onClose,
}: {
  cookAlong: CookAlong;
  token: string | null;
  children: Child[];
  isAdmin: boolean;
  onOpenRecipe: (recipeId: string) => void;
  onClose: () => void;
}) {
  const [posts, setPosts] = useState<ClassPost[] | null>(null);
  const [error, setError] = useState("");
  const [showPost, setShowPost] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ posts: ClassPost[] }>(`/api/cook-alongs/${cookAlong.id}/posts`, { token });
      setPosts(data.posts);
      setError("");
    } catch (err) {
      setError(errorText(err, "Couldn't load posts."));
      setPosts((current) => current ?? []);
    }
  }, [cookAlong.id, token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleHidden(post: ClassPost) {
    try {
      await apiFetch(`/api/posts/${post.id}/${post.hidden ? "unhide" : "hide"}`, { method: "POST", token });
      await load();
    } catch (err) {
      setError(errorText(err, "Couldn't update that post."));
    }
  }

  async function remove(post: ClassPost) {
    const { ok } = await confirmAlert({
      title: isAdmin && !post.isMine ? "Remove this family's post?" : "Delete your post?",
      message: "The photo and note leave the class gallery.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: "DELETE", token });
      await load();
    } catch (err) {
      setError(errorText(err, "Couldn't delete that post."));
    }
  }

  return (
    <Sheet title={cookAlong.title} detent="large" grouped onClose={onClose}>
      <div className="cook-along-prompt">
        <p>{cookAlong.prompt || "Share what your family cooked."}</p>
        <span>
          {cookAlong.status === "open" ? "Open" : "Closed"}
          {cookAlong.dueDate ? ` · due ${cookAlong.dueDate}` : ""}
        </span>
      </div>
      {cookAlong.status === "open" && (
        <div className="class-actions">
          <Button block icon="camera" onClick={() => setShowPost(true)}>
            Share a cook
          </Button>
        </div>
      )}
      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}
      {posts === null ? (
        <div className="class-loading">
          <SkeletonRows count={2} />
        </div>
      ) : posts.length === 0 ? (
        <EmptyState icon="camera" title="No cooks yet" message="Be the first to share a photo of your family's dish." />
      ) : (
        <Section header={`${posts.length} ${posts.length === 1 ? "cook" : "cooks"}`}>
          {posts.map((post) => (
            <li className="ui-row-item" key={post.id}>
              <div className={`ui-row has-leading class-post${post.hidden ? " is-hidden" : ""}`}>
                <span className="ui-row-leading">
                  <Thumb src={post.photoUrl} size={60} />
                </span>
                <span className="ui-row-text">
                  <span className="ui-row-title is-headline">
                    {post.childName} {post.isMine && <YouChip />}
                  </span>
                  {post.note && <span className="class-post-note">{post.note}</span>}
                  <button type="button" className="class-post-recipe" onClick={() => onOpenRecipe(post.recipeId)}>
                    {post.recipeTitle}
                  </button>
                  <span className="ui-row-subtitle">
                    {new Date(post.createdAt).toLocaleDateString()}
                    {post.hidden ? " · Hidden" : ""}
                  </span>
                </span>
                <span className="class-post-actions">
                  {isAdmin && (
                    <Button kind="text" onClick={() => void toggleHidden(post)}>
                      {post.hidden ? "Unhide" : "Hide"}
                    </Button>
                  )}
                  {post.canDelete && (
                    <Button kind="text" destructive onClick={() => void remove(post)}>
                      Delete
                    </Button>
                  )}
                </span>
              </div>
            </li>
          ))}
        </Section>
      )}
      {showPost && (
        <PostSheet
          cookAlong={cookAlong}
          cookAlongs={[cookAlong]}
          children={children}
          token={token}
          onClose={() => setShowPost(false)}
          onPosted={() => {
            setShowPost(false);
            void load();
          }}
        />
      )}
    </Sheet>
  );
}

/** Unique, readable labels for a picker built from items that may share names. */
function labelled<T>(items: T[], labelOf: (item: T) => string) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = labelOf(item);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { item, label: count > 1 ? `${base} (${count})` : base };
  });
}

function PostSheet({
  cookAlong,
  cookAlongs,
  children,
  token,
  onClose,
  onPosted,
}: {
  cookAlong: CookAlong | null;
  cookAlongs: CookAlong[];
  children: Child[];
  token: string | null;
  onClose: () => void;
  onPosted: () => void;
}) {
  const openCookAlongs = cookAlongs.filter((item) => item.status === "open");
  const [selectedCookAlong, setSelectedCookAlong] = useState(cookAlong?.id ?? openCookAlongs[0]?.id ?? "");
  const [childId, setChildId] = useState(children[0]?.id ?? "");
  const [recipeId, setRecipeId] = useState("");
  const [note, setNote] = useState("");
  const [publish, setPublish] = useState(false);
  const [recipes, setRecipes] = useState<RecipeOption[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selectedRecipe = useMemo(() => recipes.find((item) => item.id === recipeId), [recipeId, recipes]);

  useEffect(() => {
    apiFetch<{ recipes: RecipeOption[] }>("/api/recipes", { token })
      .then((data) => setRecipes(data.recipes))
      .catch(() => setError("Couldn't load your recipes."));
  }, [token]);

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const cookAlongOptions = labelled(openCookAlongs, (item) => item.title);
  const childOptions = labelled(children, (child) => child.displayName);
  const recipeOptions = labelled(recipes, (item) => (item.visibility === "private" ? `${item.title} (Private)` : item.title));

  async function submit() {
    if (busy) return;
    if (!selectedCookAlong) return setError("There's no open Cook-Along right now.");
    if (!childId) return setError(children.length ? "Choose who cooked." : "Add your child under Families first.");
    if (!recipeId) return setError("Choose the recipe you cooked.");
    setBusy(true);
    setError("");
    try {
      const created = await apiFetch<{ post: ClassPost }>(`/api/cook-alongs/${selectedCookAlong}/posts`, {
        method: "POST",
        token,
        body: JSON.stringify({ childId, recipeId, note, visibility: publish ? "public" : undefined }),
      });
      if (photo) {
        const blob = await compressPhoto(photo);
        await uploadImage(`/api/posts/${created.post.id}/photo`, blob, token, "image/jpeg");
      }
      onPosted();
    } catch (err) {
      setError(errorText(err, "Couldn't share that post."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Share a Cook" detent="large" grouped onClose={onClose} onConfirm={() => void submit()} confirmLabel="Share" busy={busy}>
      <Section footer={error || undefined} error={Boolean(error)}>
        {cookAlongOptions.length > 1 && (
          <PickerRow
            label="Cook-Along"
            value={cookAlongOptions.find((option) => option.item.id === selectedCookAlong)?.label ?? ""}
            options={cookAlongOptions.map((option) => option.label)}
            onChange={(label) => setSelectedCookAlong(cookAlongOptions.find((option) => option.label === label)?.item.id ?? "")}
          />
        )}
        <PickerRow
          label="Who cooked?"
          value={childOptions.find((option) => option.item.id === childId)?.label ?? (children.length ? "" : "Add a child first")}
          options={childOptions.map((option) => option.label)}
          onChange={(label) => setChildId(childOptions.find((option) => option.label === label)?.item.id ?? "")}
        />
        <PickerRow
          label="Recipe"
          value={recipeOptions.find((option) => option.item.id === recipeId)?.label ?? "Choose"}
          options={recipeOptions.map((option) => option.label)}
          onChange={(label) => setRecipeId(recipeOptions.find((option) => option.label === label)?.item.id ?? "")}
        />
        <TextRow label="Note" value={note} onChange={setNote} placeholder="What did they think?" maxLength={140} enterKeyHint="done" />
      </Section>

      <Section header="Photo">
        <li className="ui-row-item">
          <div className="ui-row class-photo-row">
            <Thumb src={preview} size={60} />
            <label className="ui-btn ui-press text">
              <span>{preview ? "Change photo" : "Take or choose a photo"}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="ui-sr"
                onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </li>
      </Section>

      {selectedRecipe && (
        <Section
          footer={
            selectedRecipe.canEdit
              ? "Only your own recipes can be made public."
              : "This recipe stays Class only. Only its owner can make it public."
          }
        >
          {selectedRecipe.canEdit && <SwitchRow label="Also share on Discover" checked={publish} onChange={setPublish} />}
        </Section>
      )}
    </Sheet>
  );
}

function CookAlongForm({
  classId,
  token,
  onClose,
  onCreated,
}: {
  classId: string;
  token: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy) return;
    if (!title.trim()) return setError("Give the Cook-Along a title.");
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/api/classes/${classId}/cook-alongs`, {
        method: "POST",
        token,
        body: JSON.stringify({ title: title.trim(), prompt: prompt.trim(), dueDate: dueDate || null }),
      });
      onCreated();
    } catch (err) {
      setError(errorText(err, "Couldn't start that Cook-Along."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="New Cook-Along" detent="large" grouped onClose={onClose} onConfirm={() => void submit()} confirmLabel="Start" busy={busy}>
      <Section footer={error || "Families see the prompt and share what they cooked."} error={Boolean(error)}>
        <TextRow label="Title" value={title} onChange={setTitle} placeholder="This week: soup" maxLength={120} enterKeyHint="next" error={Boolean(error) && !title.trim()} />
        <MultilineRow label="Prompt" value={prompt} onChange={setPrompt} placeholder="Prompt (optional): cook any soup together." maxLength={500} />
        <li className="ui-row-item">
          <div className="ui-field-row">
            <label className="ui-field-label" htmlFor="cook-along-due">
              Due date
            </label>
            <input id="cook-along-due" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </div>
        </li>
      </Section>
    </Sheet>
  );
}

/* ---------------- Gallery viewer and presentation ---------------- */

function PresentationMode({
  posts,
  start,
  isAdmin,
  token,
  onOpenRecipe,
  onChanged,
  onClose,
}: {
  posts: ClassPost[];
  start: number;
  isAdmin: boolean;
  token: string | null;
  onOpenRecipe: (recipeId: string) => void;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(Math.min(start, Math.max(0, posts.length - 1)));
  const touch = useRef<number | null>(null);
  const post = posts[index];
  const go = (delta: number) => setIndex((value) => Math.min(posts.length - 1, Math.max(0, value + delta)));

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function toggleHidden() {
    if (!post) return;
    await apiFetch(`/api/posts/${post.id}/${post.hidden ? "unhide" : "hide"}`, { method: "POST", token }).catch(() => undefined);
    await onChanged();
  }

  return (
    <div
      className="presentation-v2 ui-root"
      role="dialog"
      aria-modal="true"
      aria-label="Gallery"
      onTouchStart={(event: ReactTouchEvent) => (touch.current = event.touches[0].clientX)}
      onTouchEnd={(event: ReactTouchEvent) => {
        const startX = touch.current;
        touch.current = null;
        if (startX === null) return;
        const dx = event.changedTouches[0].clientX - startX;
        if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className="presentation-v2-bar">
        <ToolbarButton icon="x" label="Close" onClick={onClose} />
        <span>{posts.length ? `${index + 1} / ${posts.length}` : ""}</span>
        {isAdmin && post ? (
          <Button kind="gray" small onClick={() => void toggleHidden()}>
            {post.hidden ? "Unhide" : "Hide"}
          </Button>
        ) : (
          <span />
        )}
      </div>
      <div className="presentation-v2-stage">
        {post?.photoUrl ? <img src={post.photoUrl} alt={`${post.childName}'s dish`} /> : <Icon name="utensils" size={48} />}
      </div>
      {post && (
        <div className="presentation-v2-caption">
          <p className="presentation-v2-child">
            {post.childName}
            {post.hidden ? " · Hidden" : ""}
          </p>
          <button type="button" onClick={() => onOpenRecipe(post.recipeId)}>
            {post.recipeTitle}
          </button>
          {post.note && <p>{post.note}</p>}
        </div>
      )}
      <div className="presentation-v2-nav">
        <ToolbarButton icon="chevron-left" label="Previous" onClick={() => go(-1)} />
        <ToolbarButton icon="chevron-right" label="Next" onClick={() => go(1)} />
      </div>
    </div>
  );
}

function CookbookView({ classId, token, onClose }: { classId: string; token: string | null; onClose: () => void }) {
  const [data, setData] = useState<{
    class: ClassSummary;
    exportedAt: string;
    recipes: Array<{
      id: string;
      title: string;
      description: string;
      imageUrl: string | null;
      prepTimeMinutes: number;
      baseServings: number | null;
      ingredients: Array<{ amount: number | null; unit: string; name: string }>;
      steps: string[];
      allergenTags: string[];
      postedIn: Array<{ cookAlongTitle: string }>;
    }>;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<NonNullable<typeof data>>(`/api/classes/${classId}/cookbook`, { token })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [classId, token]);

  return (
    <div className="cookbook-overlay ui-root">
      <div className="cookbook-toolbar">
        <ToolbarButton icon="x" label="Close cookbook" onClick={onClose} />
        <Button small onClick={() => window.print()}>
          Print or save PDF
        </Button>
      </div>
      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}
      {!data ? (
        <div className="class-loading">
          <SkeletonRows count={3} />
        </div>
      ) : (
        <article className="cookbook-print">
          <header className="cookbook-cover">
            <p className="cookbook-eyebrow">Class cookbook</p>
            <h1>{data.class.name}</h1>
            <p>
              {data.recipes.length} {data.recipes.length === 1 ? "recipe" : "recipes"} · {new Date(data.exportedAt).toLocaleDateString()}
            </p>
          </header>
          {data.recipes.length === 0 ? (
            <p>No class recipes yet. Share a Cook-Along to start the cookbook.</p>
          ) : (
            data.recipes.map((recipe) => (
              <section key={recipe.id} className="cookbook-recipe">
                <h2>{recipe.title}</h2>
                {recipe.description && <p>{recipe.description}</p>}
                <p className="cookbook-meta">
                  {recipe.prepTimeMinutes} min
                  {recipe.baseServings ? ` · serves ${recipe.baseServings}` : ""}
                  {recipe.allergenTags.length ? ` · ${recipe.allergenTags.join(", ")}` : ""}
                </p>
                <div className="cookbook-columns">
                  <div>
                    <h3>Ingredients</h3>
                    <ul>
                      {recipe.ingredients.map((item, index) => (
                        <li key={index}>{[item.amount, item.unit, item.name].filter(Boolean).join(" ")}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3>Steps</h3>
                    <ol>
                      {recipe.steps.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>
              </section>
            ))
          )}
        </article>
      )}
    </div>
  );
}

/* ---------------- Families ---------------- */

function FamiliesTab({
  classId,
  token,
  isAdmin,
  members,
  requests,
  children,
  onChanged,
  onError,
}: {
  classId: string;
  token: string | null;
  isAdmin: boolean;
  members: ClassMember[];
  requests: JoinRequest[];
  children: Child[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [newChild, setNewChild] = useState("");
  const [busy, setBusy] = useState(false);
  const [memberMenu, setMemberMenu] = useState<{ member: ClassMember; anchor: HTMLElement } | null>(null);

  async function act(action: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    try {
      await action();
      await onChanged();
    } catch (err) {
      onError(errorText(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  async function addChild() {
    const name = newChild.trim();
    if (!name) return;
    await act(
      () => apiFetch(`/api/classes/${classId}/children`, { method: "POST", token, body: JSON.stringify({ displayName: name }) }),
      "Couldn't add that child.",
    );
    setNewChild("");
  }

  async function removeChild(child: Child) {
    const { ok } = await confirmAlert({
      title: `Remove ${child.displayName}?`,
      message: "Their name and any gallery posts for this child leave the class.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (ok) await act(() => apiFetch(`/api/classes/${classId}/children/${child.id}`, { method: "DELETE", token }), "Couldn't remove that child.");
  }

  async function decide(memberId: string, decision: "approve" | "decline") {
    let message = "";
    if (decision === "decline") {
      const answer = await confirmAlert({
        title: "Decline this request?",
        message: "You can add a short note for the family.",
        confirmLabel: "Decline",
        destructive: true,
        input: { label: "Message to the family", placeholder: "Optional message" },
      });
      if (!answer.ok) return;
      message = answer.value;
    }
    await act(
      () => apiFetch(`/api/classes/${classId}/requests/${memberId}`, { method: "POST", token, body: JSON.stringify({ decision, message }) }),
      "Couldn't update that request.",
    );
  }

  async function approveAll() {
    const { ok } = await confirmAlert({ title: `Approve all ${requests.length} requests?`, confirmLabel: "Approve all" });
    if (ok) await act(() => apiFetch(`/api/classes/${classId}/requests/approve-all`, { method: "POST", token }), "Couldn't approve those requests.");
  }

  async function onMemberAction(member: ClassMember, value: string) {
    setMemberMenu(null);
    if (value === "admin") {
      await act(() => apiFetch(`/api/classes/${classId}/members/${member.id}/admin`, { method: "POST", token }), "Couldn't make that member an admin.");
    } else if (value === "remove") {
      const { ok } = await confirmAlert({
        title: `Remove ${member.displayName || "this family"}?`,
        message: "They lose access to the class and its gallery.",
        confirmLabel: "Remove",
        destructive: true,
      });
      if (ok) await act(() => apiFetch(`/api/classes/${classId}/members/${member.id}`, { method: "DELETE", token }), "Couldn't remove that member.");
    }
  }

  return (
    <>
      <Section header="Your children" footer="Other families in this class can see these names; public pages never do.">
        {children.map((child) => (
          <Row
            key={child.id}
            title={child.displayName}
            trailing={
              <Button kind="text" destructive disabled={busy} onClick={() => void removeChild(child)}>
                Remove
              </Button>
            }
          />
        ))}
        {children.length < 5 && (
          <li className="ui-row-item">
            <div className="ui-field-row">
              <input
                aria-label="Child's first name or nickname"
                value={newChild}
                maxLength={60}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Add a child (first name or nickname)"
                onChange={(event) => setNewChild(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void addChild();
                  }
                }}
              />
              <Button kind="text" main disabled={busy || !newChild.trim()} onClick={() => void addChild()}>
                Add
              </Button>
            </div>
          </li>
        )}
      </Section>

      {isAdmin && requests.length > 0 && (
        <Section header="Requests to join">
          {requests.map((request) => (
            <Row
              key={request.id}
              headline
              title={request.displayName || request.email}
              subtitle={request.children.map((child) => child.displayName).join(", ") || "No child listed"}
              trailing={
                <span className="class-request-actions">
                  <Button small disabled={busy} onClick={() => void decide(request.id, "approve")}>
                    Approve
                  </Button>
                  <Button kind="gray" small disabled={busy} onClick={() => void decide(request.id, "decline")}>
                    Decline
                  </Button>
                </span>
              }
            />
          ))}
          {requests.length > 1 && <Row title="Approve all" centered onClick={() => void approveAll()} />}
        </Section>
      )}

      <Section header="Members">
        {members.map((member) => (
          <Row
            key={member.id}
            headline
            title={
              <span className="class-member-title">
                {member.displayName || (isAdmin ? member.email : "A family")}
                {member.role === "admin" && <span className="class-admin-chip">Admin</span>}
              </span>
            }
            subtitle={member.children.map((child) => child.displayName).join(", ") || "No child listed"}
            trailing={
              isAdmin && member.role !== "admin" ? (
                <button
                  type="button"
                  className="ui-toolbar-btn ui-press class-member-more"
                  aria-label={`Options for ${member.displayName || "this family"}`}
                  onClick={(event) => setMemberMenu({ member, anchor: event.currentTarget })}
                >
                  <Icon name="ellipsis" size={20} />
                </button>
              ) : undefined
            }
          />
        ))}
      </Section>
      {memberMenu && (
        <Menu
          anchor={memberMenu.anchor}
          label="Member"
          items={[
            { value: "admin", label: "Make admin" },
            { value: "remove", label: "Remove from class", destructive: true },
          ]}
          onSelect={(value) => void onMemberAction(memberMenu.member, value)}
          onClose={() => setMemberMenu(null)}
        />
      )}
    </>
  );
}

/* ---------------- Settings ---------------- */

function SettingsSheet({
  current,
  token,
  onChanged,
  onClose,
  onLeft,
}: {
  current: ClassSummary;
  token: string | null;
  onChanged: () => Promise<void>;
  onClose: () => void;
  onLeft: () => void;
}) {
  const [name, setName] = useState(current.name);
  const [description, setDescription] = useState(current.description);
  const [joinMode, setJoinMode] = useState(current.joinMode);
  const [joinCodeActive, setJoinCodeActive] = useState(current.joinCodeActive);
  const [joinCode, setJoinCode] = useState(current.joinCode ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function patch(changes: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const data = await apiFetch<{ class: ClassSummary }>(`/api/classes/${current.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify(changes),
      });
      if (data.class.joinCode) setJoinCode(data.class.joinCode);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "Couldn't save those settings."));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    const { ok } = await confirmAlert({
      title: "Reset the class code?",
      message: "The old code and link stop working.",
      confirmLabel: "Reset code",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ class: ClassSummary }>(`/api/classes/${current.id}/regenerate-code`, { method: "POST", token });
      if (data.class.joinCode) setJoinCode(data.class.joinCode);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "Couldn't reset the code."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!current.archived) {
      const { ok } = await confirmAlert({
        title: "Archive this class?",
        message: "The gallery and cookbook stay readable, but no new Cook-Alongs can start.",
        confirmLabel: "Archive",
        destructive: true,
      });
      if (!ok) return;
    }
    await patch({ archived: !current.archived });
  }

  async function leave() {
    const { ok } = await confirmAlert({
      title: "Leave this class?",
      message: "Your child's posts will be hidden from the class.",
      confirmLabel: "Leave",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${current.id}/leave`, { method: "POST", token });
      onClose();
      onLeft();
    } catch (err) {
      setError(errorText(err, "Couldn't leave the class."));
    }
  }

  const joinLink = `${window.location.origin}/join/${joinCode}`;
  const detailsChanged = name !== current.name || description !== current.description;

  return (
    <Sheet title="Class Settings" detent="large" grouped onClose={onClose}>
      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}
      <Section header="Class details">
        <TextRow label="Name" value={name} onChange={setName} maxLength={80} enterKeyHint="next" />
        <MultilineRow label="Description" value={description} onChange={setDescription} placeholder="Description" maxLength={300} />
        {detailsChanged && <Row title="Save details" centered onClick={() => void patch({ name, description })} />}
      </Section>

      <Section header="Joining" footer={joinMode === "approve" ? "You approve each family before they see the class." : "Families join instantly with the code."}>
        <SwitchRow
          label="Review each request"
          checked={joinMode === "approve"}
          onChange={(checked) => {
            const next = checked ? "approve" : "open";
            setJoinMode(next);
            void patch({ joinMode: next });
          }}
        />
        <SwitchRow
          label="Accept new families"
          checked={joinCodeActive}
          onChange={(checked) => {
            setJoinCodeActive(checked);
            void patch({ joinCodeActive: checked });
          }}
        />
        {joinCode && (
          <Row
            title="Class code"
            trailing={
              <>
                <span className="class-code">{joinCode}</span>
                <Button
                  kind="gray"
                  small
                  onClick={() => {
                    void navigator.clipboard?.writeText(joinLink);
                    setCopied(true);
                  }}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
              </>
            }
          />
        )}
        {joinCode && <Row title="Reset code" onClick={() => void regenerate()} />}
      </Section>

      <Section footer={current.archived ? "Unarchive to start new Cook-Alongs again." : "Archiving keeps the gallery and cookbook but stops new Cook-Alongs."}>
        <Row title={current.archived ? "Unarchive class" : "Archive class"} destructive={!current.archived} centered onClick={() => void toggleArchive()} />
      </Section>
      <Section>
        <Row title="Leave class" destructive centered onClick={() => void leave()} />
      </Section>
      {busy && <span className="ui-sr" role="status">Saving…</span>}
    </Sheet>
  );
}
