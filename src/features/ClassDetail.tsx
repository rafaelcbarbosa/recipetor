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
import { formatDate, useT, type Translate } from "../lib/i18n";
import { formatQuantity } from "../lib/recipe";
import { allergenLabel, unitLabel } from "../lib/tags";
import { displayAmount } from "../units";
import { useUnitSetting } from "../lib/unitSystem";
import {
  Button,
  ButtonStack,
  confirmAlert,
  EmptyState,
  Icon,
  Menu,
  MultilineRow,
  PickerRow,
  ActionButton,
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

/** A Cook-Along's due date ("2026-12-12") as "Fri, Dec 12" / "sex., 12 de dez.". */
function dueDateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : formatDate(parsed, { weekday: "short", day: "numeric", month: "short" });
}

/** "Open · due Fri, Dec 12" / "Aberto · até sex., 12 de dez." */
function cookAlongStatus(t: Translate, item: Pick<CookAlong, "status" | "dueDate">) {
  const status = item.status === "open" ? t("cookAlong.open") : t("cookAlong.closed");
  return item.dueDate ? t("cookAlong.statusDue", { status, date: dueDateLabel(item.dueDate) }) : status;
}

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
  const t = useT();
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
      setError(errorText(err, t("class.error.open")));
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
      setError(errorText(err, t("class.error.load")));
    }
  }, [classId, detail, isAdmin, tab, token, t]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  async function refreshAfterChange() {
    await load();
    await loadTab();
  }

  async function cancelRequest() {
    const { ok } = await confirmAlert({
      title: t("class.cancelRequest.title"),
      message: t("class.cancelRequest.message"),
      confirmLabel: t("class.cancelRequest.action"),
      cancelLabel: t("class.cancelRequest.keep"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${classId}/cancel-request`, { method: "POST", token });
      onBack();
    } catch (err) {
      setError(errorText(err, t("class.cancelRequest.failed")));
    }
  }

  async function leave() {
    const { ok } = await confirmAlert({
      title: t("class.leave.title"),
      message: t("class.leave.message"),
      confirmLabel: t("class.leave.action"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${classId}/leave`, { method: "POST", token });
      onBack();
    } catch (err) {
      setError(errorText(err, t("class.leave.failed")));
    }
  }

  async function shareCode(current: ClassSummary) {
    const link = current.joinLink ?? (current.joinCode ? `${window.location.origin}/join/${current.joinCode}` : "");
    if (!link) return;
    try {
      if (navigator.share) await navigator.share({ title: current.name, text: t("class.shareCode.text", { name: current.name }), url: link });
      else await navigator.clipboard.writeText(link);
    } catch {
      // Share sheet dismissed.
    }
  }

  if (loading || !detail?.class) {
    return (
      <div className="class-detail ui-root">
        <PushedNavBar title={t("screen.class")} onBack={onBack} />
        {loading ? (
          <div className="class-loading">
            <SkeletonRows count={3} />
          </div>
        ) : (
          <EmptyState icon="users" title={t("class.unavailable.title")} message={error || t("class.unavailable.message")} />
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
          title={t("classes.waitingApproval")}
          message={t("class.pending.message")}
          actions={
            <>
              <Button kind="gray" onClick={() => void load()}>
                {t("class.pending.check")}
              </Button>
              <Button kind="text" destructive onClick={() => void cancelRequest()}>
                {t("class.cancelRequest.action")}
              </Button>
            </>
          }
        />
        {children.length > 0 && (
          <Section header={t("class.pending.request")} footer={error || undefined} error={Boolean(error)}>
            <Row title={t("class.pending.children", { count: children.length })} trailing={children.map((child) => child.displayName).join(", ")} />
          </Section>
        )}
      </div>
    );
  }

  const canShareCode = Boolean(current.joinLink || current.joinCode);
  const menuItems = [
    { value: "cookbook", label: t("class.cookbook") },
    { value: "library", label: t("class.menu.library") },
    { value: "leave", label: t("class.menu.leave"), destructive: true, groupStart: true },
  ];

  return (
    <div className="class-detail ui-root">
      <PushedNavBar
        title={current.name}
        onBack={onBack}
        trailing={
          <>
            {canShareCode && <ActionButton icon="share" label={t("class.shareCode")} onClick={() => void shareCode(current)} />}
            {isAdmin && <ActionButton icon="settings" label={t("class.settings")} onClick={() => setShowSettings(true)} />}
            <span ref={moreRef} className="ui-menu-anchor">
              <ActionButton icon="ellipsis" label={t("common.more")} onClick={() => setMenuOpen((open) => !open)} />
            </span>
          </>
        }
      />
      {menuOpen && moreRef.current && (
        <Menu
          anchor={moreRef.current}
          label={t("screen.class")}
          items={menuItems}
          onSelect={(value) => {
            setMenuOpen(false);
            if (value === "cookbook") setShowCookbook(true);
            else if (value === "library") onOpenLibrary();
            else if (value === "leave") void leave();
          }}
          onClose={() => setMenuOpen(false)}
        />
      )}

      <div className="class-tabs">
        <Segmented
          label={t("class.sections")}
          role="tablist"
          fit={t.language === "pt-BR"}
          value={tab}
          onChange={setTab}
          options={[
            { value: "cook-alongs", label: t("class.tab.cookAlongs") },
            { value: "gallery", label: t("class.tab.gallery") },
            {
              value: "families",
              label: isAdmin && current.pendingApprovals > 0 ? t("class.tab.familiesCount", { count: current.pendingApprovals }) : t("class.tab.families"),
            },
          ]}
        />
      </div>
      <p className="class-subtitle">
        {t("classes.families", { count: current.memberCount })}
        {current.archived ? t("class.archived") : ""}
      </p>

      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}

      {tab === "cook-alongs" && (
        <>
          {!current.archived && (
            <div className="class-actions">
              <ButtonStack>
                {isAdmin && (
                  <Button block icon="plus" onClick={() => setShowCookAlongForm(true)}>
                    {t("cookAlong.new")}
                  </Button>
                )}
                <Button kind={isAdmin ? "tinted" : "filled"} block icon="camera" onClick={() => setShowPost(true)}>
                  {t("post.share")}
                </Button>
              </ButtonStack>
            </div>
          )}
          {cookAlongs.length === 0 ? (
            <EmptyState
              icon="chef-hat"
              title={t("cookAlong.empty.title")}
              message={isAdmin ? t("cookAlong.empty.admin") : t("cookAlong.empty.family")}
            />
          ) : (
            <Section>
              {cookAlongs.map((item) => (
                <Row
                  key={item.id}
                  headline
                  title={item.title}
                  subtitle={cookAlongStatus(t, item)}
                  trailing={t("cookAlong.cooks", { count: item.postCount })}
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
              {t("class.cookbook")}
            </Button>
            {gallery.some((post) => !post.hidden) && (
              <Button kind="gray" small onClick={() => setPresentAt(0)}>
                {t("gallery.present")}
              </Button>
            )}
          </div>
          {gallery.length === 0 ? (
            <EmptyState icon="camera" title={t("gallery.empty.title")} message={t("gallery.empty.message")} />
          ) : (
            <div className="class-gallery">
              {gallery.map((post, index) => (
                <button
                  key={post.id}
                  type="button"
                  className={`class-gallery-item ui-press${post.hidden ? " is-hidden" : ""}`}
                  aria-label={post.hidden ? t("gallery.itemHidden", { child: post.childName, recipe: post.recipeTitle }) : `${post.childName}: ${post.recipeTitle}`}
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
  const t = useT();
  const [posts, setPosts] = useState<ClassPost[] | null>(null);
  const [error, setError] = useState("");
  const [showPost, setShowPost] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ posts: ClassPost[] }>(`/api/cook-alongs/${cookAlong.id}/posts`, { token });
      setPosts(data.posts);
      setError("");
    } catch (err) {
      setError(errorText(err, t("post.error.load")));
      setPosts((current) => current ?? []);
    }
  }, [cookAlong.id, token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleHidden(post: ClassPost) {
    try {
      await apiFetch(`/api/posts/${post.id}/${post.hidden ? "unhide" : "hide"}`, { method: "POST", token });
      await load();
    } catch (err) {
      setError(errorText(err, t("post.error.update")));
    }
  }

  async function remove(post: ClassPost) {
    const { ok } = await confirmAlert({
      title: isAdmin && !post.isMine ? t("post.remove.title") : t("post.delete.title"),
      message: t("post.delete.message"),
      confirmLabel: t("common.delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: "DELETE", token });
      await load();
    } catch (err) {
      setError(errorText(err, t("post.error.delete")));
    }
  }

  return (
    <Sheet title={cookAlong.title} detent="large" grouped onClose={onClose}>
      <div className="cook-along-prompt">
        <p>{cookAlong.prompt || t("cookAlong.defaultPrompt")}</p>
        <span>{cookAlongStatus(t, cookAlong)}</span>
      </div>
      {cookAlong.status === "open" && (
        <div className="class-actions">
          <Button block icon="camera" onClick={() => setShowPost(true)}>
            {t("post.share")}
          </Button>
        </div>
      )}
      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}
      {posts === null ? (
        <div className="class-loading">
          <SkeletonRows count={2} />
        </div>
      ) : posts.length === 0 ? (
        <EmptyState icon="camera" title={t("post.empty.title")} message={t("post.empty.message")} />
      ) : (
        <Section header={t("cookAlong.cooks", { count: posts.length })}>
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
                    {formatDate(new Date(post.createdAt), { day: "numeric", month: "short", year: "numeric" })}
                    {post.hidden ? ` · ${t("post.hidden")}` : ""}
                  </span>
                </span>
                <span className="class-post-actions">
                  {isAdmin && (
                    <Button kind="text" onClick={() => void toggleHidden(post)}>
                      {post.hidden ? t("post.unhide") : t("post.hide")}
                    </Button>
                  )}
                  {post.canDelete && (
                    <Button kind="text" destructive onClick={() => void remove(post)}>
                      {t("common.delete")}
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
  const t = useT();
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
      .catch(() => setError(t("post.error.recipes")));
  }, [token, t]);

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
  const recipeOptions = labelled(recipes, (item) => (item.visibility === "private" ? t("post.recipePrivate", { title: item.title }) : item.title));

  async function submit() {
    if (busy) return;
    if (!selectedCookAlong) return setError(t("post.error.noCookAlong"));
    if (!childId) return setError(children.length ? t("post.error.noChild") : t("post.error.addChild"));
    if (!recipeId) return setError(t("post.error.noRecipe"));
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
      setError(errorText(err, t("post.error.share")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t("post.sheet.title")} detent="large" grouped onClose={onClose} onConfirm={() => void submit()} confirmLabel={t("screen.share")} busy={busy}>
      <Section footer={error || undefined} error={Boolean(error)}>
        {cookAlongOptions.length > 1 && (
          <PickerRow
            label={t("cookAlong.name")}
            value={cookAlongOptions.find((option) => option.item.id === selectedCookAlong)?.label ?? ""}
            options={cookAlongOptions.map((option) => option.label)}
            onChange={(label) => setSelectedCookAlong(cookAlongOptions.find((option) => option.label === label)?.item.id ?? "")}
          />
        )}
        <PickerRow
          label={t("post.whoCooked")}
          value={childOptions.find((option) => option.item.id === childId)?.label ?? (children.length ? "" : t("post.addChildFirst"))}
          options={childOptions.map((option) => option.label)}
          onChange={(label) => setChildId(childOptions.find((option) => option.label === label)?.item.id ?? "")}
        />
        <PickerRow
          label={t("screen.recipe")}
          value={recipeOptions.find((option) => option.item.id === recipeId)?.label ?? t("post.choose")}
          options={recipeOptions.map((option) => option.label)}
          onChange={(label) => setRecipeId(recipeOptions.find((option) => option.label === label)?.item.id ?? "")}
        />
        <TextRow label={t("post.note")} value={note} onChange={setNote} placeholder={t("post.notePlaceholder")} maxLength={140} enterKeyHint="done" />
      </Section>

      <Section header={t("form.photo")}>
        <li className="ui-row-item">
          <div className="ui-row class-photo-row">
            <Thumb src={preview} size={60} />
            <label className="ui-btn ui-press text">
              <span>{preview ? t("post.changePhoto") : t("post.takePhoto")}</span>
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
              ? t("post.publish.own")
              : t("post.publish.notOwn")
          }
        >
          {selectedRecipe.canEdit && <SwitchRow label={t("post.publish")} checked={publish} onChange={setPublish} />}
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
  const t = useT();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy) return;
    if (!title.trim()) return setError(t("cookAlong.form.noTitle"));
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
      setError(errorText(err, t("cookAlong.form.failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t("cookAlong.new")} detent="large" grouped onClose={onClose} onConfirm={() => void submit()} confirmLabel={t("cookAlong.form.start")} busy={busy}>
      <Section footer={error || t("cookAlong.form.footer")} error={Boolean(error)}>
        <TextRow label={t("form.titleField")} value={title} onChange={setTitle} placeholder={t("cookAlong.form.titlePlaceholder")} maxLength={120} enterKeyHint="next" error={Boolean(error) && !title.trim()} />
        <MultilineRow label={t("cookAlong.form.prompt")} value={prompt} onChange={setPrompt} placeholder={t("cookAlong.form.promptPlaceholder")} maxLength={500} />
        <li className="ui-row-item">
          <div className="ui-field-row">
            <label className="ui-field-label" htmlFor="cook-along-due">
              {t("cookAlong.form.due")}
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
  const t = useT();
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
      aria-label={t("class.tab.gallery")}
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
        <ToolbarButton icon="x" label={t("common.close")} onClick={onClose} />
        <span>{posts.length ? `${index + 1} / ${posts.length}` : ""}</span>
        {isAdmin && post ? (
          <Button kind="gray" small onClick={() => void toggleHidden()}>
            {post.hidden ? t("post.unhide") : t("post.hide")}
          </Button>
        ) : (
          <span />
        )}
      </div>
      <div className="presentation-v2-stage">
        {post?.photoUrl ? <img src={post.photoUrl} alt={t("gallery.dishOf", { child: post.childName })} /> : <Icon name="utensils" size={48} />}
      </div>
      {post && (
        <div className="presentation-v2-caption">
          <p className="presentation-v2-child">
            {post.childName}
            {post.hidden ? ` · ${t("post.hidden")}` : ""}
          </p>
          <button type="button" onClick={() => onOpenRecipe(post.recipeId)}>
            {post.recipeTitle}
          </button>
          {post.note && <p>{post.note}</p>}
        </div>
      )}
      <div className="presentation-v2-nav">
        <ToolbarButton icon="chevron-left" label={t("common.previous")} onClick={() => go(-1)} />
        <ToolbarButton icon="chevron-right" label={t("common.next")} onClick={() => go(1)} />
      </div>
    </div>
  );
}

function CookbookView({ classId, token, onClose }: { classId: string; token: string | null; onClose: () => void }) {
  const t = useT();
  const units = useUnitSetting();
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
        <ToolbarButton icon="x" label={t("cookbook.close")} onClick={onClose} />
        <Button small onClick={() => window.print()}>
          {t("cookbook.print")}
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
            <p className="cookbook-eyebrow">{t("class.cookbook")}</p>
            <h1>{data.class.name}</h1>
            <p>
              {t("library.countRecipes", { count: data.recipes.length })} ·{" "}
              {formatDate(new Date(data.exportedAt), { day: "numeric", month: "long", year: "numeric" })}
            </p>
          </header>
          {data.recipes.length === 0 ? (
            <p>{t("cookbook.empty")}</p>
          ) : (
            data.recipes.map((recipe) => (
              <section key={recipe.id} className="cookbook-recipe">
                <h2>{recipe.title}</h2>
                {recipe.description && <p>{recipe.description}</p>}
                <p className="cookbook-meta">
                  {t("recipe.minutes", { minutes: recipe.prepTimeMinutes })}
                  {recipe.baseServings ? ` · ${t("cookbook.serves", { count: recipe.baseServings })}` : ""}
                  {recipe.allergenTags.length ? ` · ${recipe.allergenTags.map((tag) => allergenLabel(tag, t.language)).join(", ")}` : ""}
                </p>
                <div className="cookbook-columns">
                  <div>
                    <h3>{t("recipe.ingredients")}</h3>
                    <ul>
                      {recipe.ingredients.map((item, index) => {
                        const shown = displayAmount(item.amount, item.unit, units);
                        return (
                          <li key={index}>
                            {[shown.amount != null ? formatQuantity(shown.amount) : null, shown.unit ? unitLabel(shown.unit, shown.amount, t.language) : null, item.name]
                              .filter(Boolean)
                              .join(" ")}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <div>
                    <h3>{t("recipe.steps")}</h3>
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
  const t = useT();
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
      t("families.error.addChild"),
    );
    setNewChild("");
  }

  async function removeChild(child: Child) {
    const { ok } = await confirmAlert({
      title: t("families.removeChild.title", { name: child.displayName }),
      message: t("families.removeChild.message"),
      confirmLabel: t("common.remove"),
      destructive: true,
    });
    if (ok) await act(() => apiFetch(`/api/classes/${classId}/children/${child.id}`, { method: "DELETE", token }), t("families.error.removeChild"));
  }

  async function decide(memberId: string, decision: "approve" | "decline") {
    let message = "";
    if (decision === "decline") {
      const answer = await confirmAlert({
        title: t("families.decline.title"),
        message: t("families.decline.message"),
        confirmLabel: t("families.decline"),
        destructive: true,
        input: { label: t("families.decline.input"), placeholder: t("families.decline.placeholder") },
      });
      if (!answer.ok) return;
      message = answer.value;
    }
    await act(
      () => apiFetch(`/api/classes/${classId}/requests/${memberId}`, { method: "POST", token, body: JSON.stringify({ decision, message }) }),
      t("families.error.request"),
    );
  }

  async function approveAll() {
    const { ok } = await confirmAlert({ title: t("families.approveAll.title", { count: requests.length }), confirmLabel: t("families.approveAll") });
    if (ok) await act(() => apiFetch(`/api/classes/${classId}/requests/approve-all`, { method: "POST", token }), t("families.error.approveAll"));
  }

  async function onMemberAction(member: ClassMember, value: string) {
    setMemberMenu(null);
    if (value === "admin") {
      await act(() => apiFetch(`/api/classes/${classId}/members/${member.id}/admin`, { method: "POST", token }), t("families.error.makeAdmin"));
    } else if (value === "remove") {
      const { ok } = await confirmAlert({
        title: member.displayName ? t("families.removeChild.title", { name: member.displayName }) : t("families.removeFamily.title"),
        message: t("families.removeFamily.message"),
        confirmLabel: t("common.remove"),
        destructive: true,
      });
      if (ok) await act(() => apiFetch(`/api/classes/${classId}/members/${member.id}`, { method: "DELETE", token }), t("families.error.removeMember"));
    }
  }

  return (
    <>
      <Section header={t("families.children")} footer={t("families.children.footer")}>
        {children.map((child) => (
          <Row
            key={child.id}
            title={child.displayName}
            trailing={
              <Button kind="text" destructive disabled={busy} onClick={() => void removeChild(child)}>
                {t("common.remove")}
              </Button>
            }
          />
        ))}
        {children.length < 5 && (
          <li className="ui-row-item">
            <div className="ui-field-row">
              <input
                aria-label={t("classForm.join.child")}
                value={newChild}
                maxLength={60}
                autoComplete="off"
                enterKeyHint="done"
                placeholder={t("families.addChild.placeholder")}
                onChange={(event) => setNewChild(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void addChild();
                  }
                }}
              />
              <Button kind="text" main disabled={busy || !newChild.trim()} onClick={() => void addChild()}>
                {t("ingredient.add")}
              </Button>
            </div>
          </li>
        )}
      </Section>

      {isAdmin && requests.length > 0 && (
        <Section header={t("families.requests")}>
          {requests.map((request) => (
            <Row
              key={request.id}
              headline
              title={request.displayName || request.email}
              subtitle={request.children.map((child) => child.displayName).join(", ") || t("families.noChild")}
              trailing={
                <span className="class-request-actions">
                  <Button small disabled={busy} onClick={() => void decide(request.id, "approve")}>
                    {t("families.approve")}
                  </Button>
                  <Button kind="gray" small disabled={busy} onClick={() => void decide(request.id, "decline")}>
                    {t("families.decline")}
                  </Button>
                </span>
              }
            />
          ))}
          {requests.length > 1 && <Row title={t("families.approveAll")} centered onClick={() => void approveAll()} />}
        </Section>
      )}

      <Section header={t("families.members")}>
        {members.map((member) => (
          <Row
            key={member.id}
            headline
            title={
              <span className="class-member-title">
                {member.displayName || (isAdmin ? member.email : t("families.aFamily"))}
                {member.role === "admin" && <span className="class-admin-chip">{t("you.admin")}</span>}
              </span>
            }
            subtitle={member.children.map((child) => child.displayName).join(", ") || t("families.noChild")}
            trailing={
              isAdmin && member.role !== "admin" ? (
                <button
                  type="button"
                  className="ui-toolbar-btn ui-press class-member-more"
                  aria-label={member.displayName ? t("families.optionsFor", { name: member.displayName }) : t("families.optionsForFamily")}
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
          label={t("families.member")}
          items={[
            { value: "admin", label: t("families.makeAdmin") },
            { value: "remove", label: t("families.removeFromClass"), destructive: true },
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
  const t = useT();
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
      setError(errorText(err, t("settings.error.save")));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    const { ok } = await confirmAlert({
      title: t("settings.resetCode.title"),
      message: t("settings.resetCode.message"),
      confirmLabel: t("settings.resetCode"),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ class: ClassSummary }>(`/api/classes/${current.id}/regenerate-code`, { method: "POST", token });
      if (data.class.joinCode) setJoinCode(data.class.joinCode);
      await onChanged();
    } catch (err) {
      setError(errorText(err, t("settings.error.resetCode")));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!current.archived) {
      const { ok } = await confirmAlert({
        title: t("settings.archive.title"),
        message: t("settings.archive.message"),
        confirmLabel: t("settings.archive.action"),
        destructive: true,
      });
      if (!ok) return;
    }
    await patch({ archived: !current.archived });
  }

  async function leave() {
    const { ok } = await confirmAlert({
      title: t("class.leave.title"),
      message: t("class.leave.message"),
      confirmLabel: t("class.leave.action"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/classes/${current.id}/leave`, { method: "POST", token });
      onClose();
      onLeft();
    } catch (err) {
      setError(errorText(err, t("class.leave.failed")));
    }
  }

  const joinLink = `${window.location.origin}/join/${joinCode}`;
  const detailsChanged = name !== current.name || description !== current.description;

  return (
    <Sheet title={t("settings.title")} detent="large" grouped onClose={onClose}>
      {error && <p className="ui-section-footer is-error class-error" role="alert">{error}</p>}
      <Section header={t("settings.details")}>
        <TextRow label={t("you.profile.name")} value={name} onChange={setName} maxLength={80} enterKeyHint="next" />
        <MultilineRow label={t("form.description")} value={description} onChange={setDescription} placeholder={t("form.description")} maxLength={300} />
        {detailsChanged && <Row title={t("settings.saveDetails")} centered onClick={() => void patch({ name, description })} />}
      </Section>

      <Section header={t("settings.joining")} footer={joinMode === "approve" ? t("settings.joining.approve") : t("settings.joining.open")}>
        <SwitchRow
          label={t("settings.review")}
          checked={joinMode === "approve"}
          onChange={(checked) => {
            const next = checked ? "approve" : "open";
            setJoinMode(next);
            void patch({ joinMode: next });
          }}
        />
        <SwitchRow
          label={t("settings.accept")}
          checked={joinCodeActive}
          onChange={(checked) => {
            setJoinCodeActive(checked);
            void patch({ joinCodeActive: checked });
          }}
        />
        {joinCode && (
          <Row
            title={t("classForm.join.code")}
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
                  {copied ? t("settings.copied") : t("settings.copy")}
                </Button>
              </>
            }
          />
        )}
        {joinCode && <Row title={t("settings.resetCode")} onClick={() => void regenerate()} />}
      </Section>

      <Section footer={current.archived ? t("settings.unarchive.footer") : t("settings.archive.footer")}>
        <Row title={current.archived ? t("settings.unarchive") : t("settings.archive")} destructive={!current.archived} centered onClick={() => void toggleArchive()} />
      </Section>
      <Section>
        <Row title={t("class.menu.leave")} destructive centered onClick={() => void leave()} />
      </Section>
      {busy && <span className="ui-sr" role="status">{t("settings.saving")}</span>}
    </Sheet>
  );
}
