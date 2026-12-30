"use client";

// /chat's pane: the conversation.
//
// `@hanzo/ai` holds the thread and `@hanzo/ui/chat` draws it — `<Chat {...useChat()} />`
// is one call by design, and the two packages were shaped to make exactly that
// call typecheck. Nothing about the conversation is written here.
//
// WHO CAN SEND: an account. `/v1/agents/chat` answers a signed-out caller
// "a validated principal is required" — measured on production, with and
// without the publishable key the bundle ships and with a browser's own Origin
// — so a visitor's first message comes back refused however the pane is drawn.
// The pane says that in the reader's words and offers the way past it; what it
// must not do is describe an account they do not have.
//
// The MODEL is the same either way: `anonymous` opens on Enso Auto, as every
// reader does, so what changes at sign-in is the menu, not the conversation.
//
// The FREE lane is about PRICE, not identity: a free turn spends no balance and
// is data-shared in exchange. That choice is made once, at onboarding, where
// the terms are linked. Nothing under the composer repeats it. Signing in buys
// the paid models and a history that follows you; it is never the price of
// asking a question.
//
// This file used to branch on `isAuthenticated` and hand a visitor a composer
// whose only action was a trip to sign-in, captioned "Sign in to send". The
// branch is gone. If the gateway refuses an anonymous free turn, that answer
// belongs in the thread where the reader can see it, not in a caption that
// pre-emptively refuses on the gateway's behalf.

import { outward } from './lib/outward';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { english, isolate, phrase, type Say } from "@hanzo/i18n";
import { useI18n } from "@hanzo/i18n/react";
import { billed, detail, familyOf, ours, planRequired, plainly, refused } from "./failure";
import { Prose } from "./Prose";
import { A2UIPreviewPane, type ActiveA2UI } from "./A2UIPreviewPane";
import {
  deleteA2UIComponent,
  emptySavedA2UISnapshot,
  getSavedA2UI,
  inferA2UITitle,
  listSavedA2UI,
  renameA2UIComponent,
  saveA2UIComponent,
  subscribeA2UILibrary,
} from "./lib/a2uiLibrary";
import { formatA2UIActionMessage, type A2UIActionEvent } from "@hanzo/ui/a2ui";
import {
  useAgent,
  useAi,
  useChat,
  type ChatMessage,
} from "@hanzo/ai/react";
import { Chat as ChatSurface, EFFORTS, Failure, Parts, Tune, useFamilies, words, type ComposerProps, type Said } from "@hanzo/ui/chat";
import { cueOf, useTour } from "./tour";
import { carriedIn, carrying, compose, partsOf, said as told, weigh } from "./lib/attach";
import { download, dropped, fileOf, pct, readable, refOf, retrieve, type Api, type FileRef, type WorkFile } from "./lib/files";
import { Followed } from "./view";
import { conversation, drop, hold, landed, paneOf, localOf, readLocal, retry, retryable, spend, take, useDraft, usePane, useWorkFile, type Held, type Via } from "./pane";
import { Face, brief as castBrief, join, roleOf, castTurn, roster as rosterLine, rosterOf, speakers, speaksOf, voiceOf } from "./cast";
import { cleanForSpeech, speakAgent } from "./speech";
import { AgentMaker, HOUSE, useAgentShelf, useCrew } from "./crew";
import { TEAM, called } from "./team";
import { ABOUT, about } from "./about";
import { buildNote } from "./demo";
import { written as lastPage } from "./lastpage";
import { Box, Button, Dialog, DialogContent, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Text, Tooltip, TooltipContent, TooltipTrigger, View, VisuallyHidden, XStack, YStack, toast } from "@hanzo/ui";
import { useMedia } from "@hanzo/gui";
import { given, tidy } from "./lib/title";
import { useIam, useIamToken } from "@hanzo/iam/react";
import { bearer, greeted, hasSession, named, org, role } from "./lib/session";
import { api } from "./lib/api";
import { app, dev, follow, go, visit } from "./lib/host";
import { useHost } from "./host";
import { chats, house, paidPlan, paused, setCreditsAfterAllowance, spends, uncapped, useLimits } from "./lib/limits";
import { LimitedBanner } from "@hanzo/ui/product/LimitedBanner";
import { NeedMoreUsageBanner, NeedMoreUsageModal } from "./NeedMoreUsage";
import type { LimitAction } from "@hanzo/ui/product/limits";
import { WEB } from "./lib/web";
import { useHydrated } from "./lib/hydrated";
import { base, served } from "./lib/ai";
import { onServed, type Served as Heard } from "./lib/served";
import { refused as worded, speech, useDictation, useTalk, useVoice } from "@hanzo/voice";
import { Bookmark, CalendarClock, Check, ChevronDown, ChevronRight, Copy, Download, FileText, Ghost, GitBranch, Globe, Image as ImageMark, KanbanSquare, Library as LibraryMark, MoreHorizontal, PanelRight, Paperclip, Pencil, Plug, Quote, RefreshCw, Share2, ShieldCheck, Sparkles, Upload, X } from "lucide-react";
import { branchName, branched } from "./lib/branch";
import { ensureChatComposerStyles } from "./chatLayout";
import { buildShareSnippet, exportMarkdownFile, formatQuote, isBookmarked, stripMarkdown, toggleBookmark } from "./lib/turnActions";
import { openModelPicker } from "./lib/model-picker";
import { open as openBoardCard, home as boardHome } from "./lib/todo";
import { useDevMode } from "./lib/dev-mode";
import { Bring } from "./bring";
import { EXPLICIT_CHOSEN, EXPLICIT_SURE, NONE as UNCHOSEN, WAIT, carried as skillsCarried, choose, isSkillAuthoring, parseSkillCommand, personas, skillCommandNote, skillContext, within, type ChooseOptions, type Chosen } from "./chosen";
import { InfoHint } from "./lib/info-hint";
import { ENSO } from "./lib/ai";
import { openThread, empty as emptyOpen, useOpen } from "./open";
import { Side } from "./Shell";
import { A2UI_KIND, OutputsCard, SEED, classifySourceOrigin, extractCitations, isA2UIBlockName, look, useSections, useSites, type CitedLink, type Mark } from "./RightPane";
import { Share, ShareDialog } from "./Share";
import { useBuildSpend, useSpend } from "./Confirm";
import { ended, why, type Failed } from "./lib/unanswered";
import { questionOf, type Turn } from "./lib/asked";
import { ConversationMenu, Delete, useThreadActions, useThreadList, type Thread } from "./thread";
import { Schedule } from "./Schedule";
import { holdItem, keepFile, useAttach, useKeep } from "./keep";
import { useKept } from "./kept";
import { dragWindow, toggleWindowMaximize } from "./WindowControls";
import { WalletPill } from "./WalletPill";
import {
  artifacts,
  lead,
  nameOf,
  PAGE,
  Panel,
  PanelToggle,
  renders,
  Served,
  Summary,
  useDeck,
  useKey,
  Roles,
  Suggestions,
  useCarry,
  useLanguage,
  useMind,
  useSuggestions,
  items as library,
  type Item,
  type Target,
  type Spend,
  book,
  hand,
  taken,
  want,
  path as devPath,
  type Act,
  type Hint,
  CHAT_MODES,
  usePanel,
  type Artifact,
  frames,
  name as tabName,
  type Kind,
  type Listen,
} from "@hanzo/dev/builder";
import type { ModelCatalogEntry as Model } from "@hanzo/ui/models/catalog";
import { payUrl, topUp } from './lib/pay';
import { requestUpgrade, Upgrade, useFree, type Ask } from './Upgrade';
import { enter, LOGIN, signUp } from './lib/destination';
import { enterAnonSignIn } from './Gate';
import { first } from './lib/first';
import { BAD } from "./lib/mix";
import { conversation as continued, askedOf, filesOf, partOf, type Part } from './lib/local'
import { brand, site, where } from './where'
import { useWindowed } from './windowed'
import { BAND, HEAD, inPane, INSET, TOUCH_HEAD } from './ground'
import { shared, useChatPreferences } from './lib/chatPreferences'
import { handleHint } from './hint'
import { ProviderMark } from './ProviderMark'
import { ToBottom } from './ToBottom'
import { useThreadScrollAnchor } from './lib/scrollAnchor'
import { isConnectedProviderModel, parseDeviceModelId, streamDeviceChat, useTeamModels } from './lib/teamModels'

/**
 * Expandable research activity disclosure for completed assistant turns.
 * Shows elapsed work time, distinguishes live web sources from connected
 * workspace/MCP tools, and reveals reasoning when carried by the turn.
 */
export function ResearchActivity({
  worked,
  reasoning,
  toolCalls,
  citations,
}: {
  worked: number;
  reasoning?: string;
  toolCalls?: ChatMessage["tool_calls"];
  citations: readonly CitedLink[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const calls = toolCalls ?? [];
  const webCalls = calls.filter((c) => classifySourceOrigin(c.function.name) === "web");
  const connectedCalls = calls.filter((c) => classifySourceOrigin(c.function.name) === "connected");
  const cleanReasoning = (reasoning ?? "").trim();
  const webCount = webCalls.length + citations.length;
  const hasDetails = Boolean(cleanReasoning || webCount > 0 || connectedCalls.length > 0);

  if (!worked && !hasDetails) return null;

  const workedLabel = worked ? t("Worked for {n}s", { n: Math.round(worked / 1000) }) : t("Research activity");

  if (!hasDetails) {
    return (
      <Text data-slot="worked-for" fontSize="$2" color="$soft">
        {workedLabel}
      </Text>
    );
  }

  const summaryParts = [
    workedLabel,
    webCount > 0 ? t("{n} web", { n: webCount }) : "",
    connectedCalls.length > 0 ? t("{n} connected", { n: connectedCalls.length }) : "",
  ].filter(Boolean);

  return (
    <YStack gap="$1.5" data-slot="research-activity" width="100%" minW={0}>
      <XStack
        render={<button type="button" />}
        data-slot="research-activity-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        self="flex-start"
        items="center"
        gap="$1.5"
        px="$1.5"
        py="$1"
        rounded="$2"
        bg="transparent"
        cursor="pointer"
        hoverStyle={{ bg: "$hover" }}
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
      >
        {open ? (
          <ChevronDown size={13} color="var(--muted-foreground)" aria-hidden />
        ) : (
          <ChevronRight size={13} color="var(--muted-foreground)" aria-hidden />
        )}
        <Text data-slot="worked-for" fontSize="$2" color="$soft">
          {summaryParts.join(" · ")}
        </Text>
      </XStack>

      {open ? (
        <YStack
          data-slot="research-activity-panel"
          pl="$3"
          py="$1.5"
          borderLeftWidth={1}
          borderColor="$edge"
          gap="$2"
          width="100%"
          minW={0}
        >
          {webCount > 0 ? (
            <YStack gap="$1" data-slot="research-web-sources" minW={0}>
              <XStack items="center" gap="$1.5">
                <Globe size={12} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$1" fontWeight="600" color="$soft">
                  {t("Web sources")}
                </Text>
              </XStack>
              {webCalls.map((call) => (
                <Text key={call.id} fontSize="$1" color="$soft" fontFamily="$mono" numberOfLines={1}>
                  {call.function.name}
                </Text>
              ))}
              {citations.map((cite) => (
                <Text
                  key={cite.id}
                  render={<a href={cite.url} target="_blank" rel="noopener noreferrer nofollow" />}
                  fontSize="$2"
                  color="$ink"
                  textDecorationLine="underline"
                  $platform-web={{ overflowWrap: "anywhere", wordBreak: "break-word", textUnderlineOffset: "2px" }}
                >
                  {cite.title} ({cite.host})
                </Text>
              ))}
            </YStack>
          ) : null}

          {connectedCalls.length > 0 ? (
            <YStack gap="$1" data-slot="research-connected-sources" minW={0}>
              <XStack items="center" gap="$1.5">
                <Plug size={12} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$1" fontWeight="600" color="$soft">
                  {t("Connected sources")}
                </Text>
              </XStack>
              {connectedCalls.map((call) => (
                <Text key={call.id} fontSize="$1" color="$soft" fontFamily="$mono" numberOfLines={1}>
                  {call.function.name}
                </Text>
              ))}
            </YStack>
          ) : null}

          {cleanReasoning ? (
            <YStack gap="$1" data-slot="research-reasoning" minW={0}>
              <Text fontSize="$1" fontWeight="600" color="$soft">
                {t("Reasoning")}
              </Text>
              <Text
                fontSize="$2"
                color="$soft"
                lineHeight="$3"
                $platform-web={{ overflowWrap: "anywhere", wordBreak: "break-word" }}
              >
                {cleanReasoning}
              </Text>
            </YStack>
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  );
}

/** A message that asks for a review: a pull request, a diff, a commit, or the review itself. */
const reviewing = (text: string): boolean =>
  /\b(pull request|pr\s*#?\d+|github\.com\/[^\s]+\/pull\/\d+|\/pull\/\d+|code[\s-]?review|ponytail|pony|review\s+(this\s+)?(pr|diff|patch|changes|commit))\b/i.test(text);

// NO REASONING PANEL HERE. Every assistant turn opened a "Thinking" disclosure
// listing seven steps — "Planning CSS extraction for chat styles", "Designing
// responsive top bar grid layout" — typed into this file as a literal array.
// They were the same seven under every answer in every conversation, and they
// described the writing of this component rather than anything a model did. A
// reasoning trace belongs to a turn; when the wire carries one it can be drawn
// from the turn, and until then the answer stands on its own.
//
// The queued-message box went with it: a second unmounted component, holding
// the file's last use of the chevrons imported for the panel.

/**
 * The text this screen arrived with, TYPED INTO THE COMPOSER — never sent.
 *
 * `?q=` means "a question came with the page", and the previous answer to that
 * was to send it on mount. That was wrong in a way one send did not fix: a link
 * is not consent to spend. The
 * question reached two routes (/chat and, once /models mounted `Ask`, that page
 * too), so `hanzo.ai/models?q=…` was a URL that spent a stranger's credits on
 * text a stranger chose and wrote it into their history. Prefilling removes the
 * whole class rather than capping it at one — a human presses send, or nothing
 * is spent.
 *
 * `q` is still CONSUMED from the address: it has done its job once it is in the
 * box, and leaving it there means a reload re-types over whatever was written
 * since.
 */
const MAX_ANON_TURNS = 3;

/** What an anonymous send says when the API refused or gave no answer. */
const NO_ANSWER = phrase("No answer came back. Sign in to keep going.");
/** What it says when the connection dropped, or the wait ran out, before an answer came: nothing to sign in for. */
const DROPPED = phrase("The connection dropped before an answer came. Try again.");
/** What it says when a host's own engine threw, refused or said nothing: not a dropped connection. */
const LOCAL_FAILED = phrase("Your local model did not answer. Try again.");
/** What it says when the reader pressed Stop before the answer came. */
const STOPPED = phrase("You stopped this answer.");
/** The turns of a conversation that say nothing a host's engine should hear. */
const SILENT = new Set(["…", STOPPED, DROPPED, NO_ANSWER]);


function readOpeningQuery(): { text: string; thread: string | null } {
  if (typeof window === "undefined") return { text: "", thread: null };
  const url = new URL(window.location.href);
  const asked = url.searchParams.get("q");
  const carried = url.searchParams.get("thread");
  let kept = "";
  try {
    kept = sessionStorage.getItem("hanzo.build.prompt") || sessionStorage.getItem("hz_prompt") || "";
  } catch {}
  return {
    text: (asked || kept || "").trim(),
    thread: (carried || "").trim() || null,
  };
}

function useOpening(): { text: string; thread: string | null } {
  const [state, setState] = useState(readOpeningQuery);
  const done = useRef(false);

  useEffect(() => {
    if (!done.current) {
      done.current = true;
      const url = new URL(window.location.href);
      const asked = url.searchParams.get("q");
      const carried = url.searchParams.get("thread");
      let kept = "";
      try {
        kept = sessionStorage.getItem("hanzo.build.prompt") || sessionStorage.getItem("hz_prompt") || "";
      } catch {}
      if (asked !== null || carried !== null || kept) {
        if ((asked && asked.trim()) || (kept && kept.trim())) {
          (window as unknown as { __hanzoAnonChat?: boolean }).__hanzoAnonChat = true;
        }
        url.searchParams.delete("q");
        url.searchParams.delete("thread");
        window.history.replaceState(
          null,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
      try {
        sessionStorage.removeItem("hanzo.build.prompt");
        sessionStorage.removeItem("hz_prompt");
      } catch {}
      const found = (asked || kept || "").trim();
      const id = (carried || "").trim() || null;
      if (found || id) {
        setState((prev) => ({
          text: found || prev.text,
          thread: id || prev.thread,
        }));
      }
    }
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt?: string }>)?.detail;
      const p = (detail?.prompt || "").trim();
      if (p) {
        try {
          sessionStorage.removeItem("hanzo.build.prompt");
          sessionStorage.removeItem("hz_prompt");
        } catch {}
        setState((prev) => ({ ...prev, text: p }));
      }
    };
    window.addEventListener("hz:anon-chat", onCustom);
    return () => window.removeEventListener("hz:anon-chat", onCustom);
  }, []);

  return state;
}

/** Types an arriving question into a composer once it lands. */
function useSeed(initial: string | undefined, set: (t: string) => void) {
  const apply = useRef(set);
  apply.current = set;
  useEffect(() => {
    if (initial) apply.current(initial);
  }, [initial]);
}

export function Chat() {
  const { isAuthenticated, isLoading } = useIam();
  const hydrated = useHydrated();
  // Read HERE, not in the child, and it stays here now that there is one child:
  // two components consuming `?q=` meant whichever mounted first stripped it and
  // the one that ended up on screen found nothing.
  const { text: opening, thread: carried } = useOpening();

  const settled = hydrated && !isLoading;
  const signedIn = isAuthenticated || hasSession();

  // The carried thread opens once there is somebody to open it for. Before
  // sign-in it waits; `rememberDestination` already keeps `?thread=` through the
  // trip to the issuer and back, so the id arrives here a second time and opens.
  useEffect(() => {
    if (carried && settled && signedIn) openThread(carried);
  }, [carried, settled, signedIn]);

  // The client is the SHELL's — one per shell, so the thread and the roster share
  // a session rather than each minting its own. `Thread` is therefore only ever
  // mounted under the provider the shell already put above it.
  //
  // ONE pane, for everyone. `anonymous` changes which models are on offer and
  // nothing else — the composer and the transcript are the same components
  // either way, because a visitor is having the same conversation.
  //
  // The conversations are NOT drawn here. `Threads` is the list and the shell
  // owns the column it sits in — one sidebar for six apps, already built, and a
  // second one in this pane would be two designs for one job. This file draws
  // the conversation; the shell draws the frame.
  return <Thread initial={opening} anonymous={!signedIn} settled={settled} />;
}

/**
 * The same conversation, embedded in a page that is not /chat.
 *
 * R8: there were TWO live chat surfaces, so /models mounts this one and the
 * second is gone. The data-share choice is made once at onboarding; this view
 * does not ask again when a message is sent. It carries no
 * heading of its own: the host page already has one, and a second `<h1>` is the
 * defect that took the landings off /chat and /dev.
 *
 * The host supplies the `AiProvider`, because the host is what knows whether it
 * already has one.
 */
export function Ask({
  placeholder,
  idle,
}: {
  placeholder?: string;
  idle?: React.ReactNode;
}) {
  const { isAuthenticated, isLoading } = useIam();
  const hydrated = useHydrated();
  const { text: opening } = useOpening();
  const signedIn = isAuthenticated || hasSession();

  if (!(hydrated && !isLoading)) return <>{idle}</>;
  return (
    <Thread
      placeholder={placeholder}
      initial={opening}
      anonymous={!signedIn}
      settled
      heading={null}
    />
  );
}

/**
 * The resting placeholder.
 *
 * The package defaults to "Ask anything" and argues for it against
 * "Message <model>" — a name that moves renames the control every time the
 * model does. This is not that: it is the PRODUCT's name — the host's brand,
 * Hanzo AI or Hanzo Team — and it is already how this file addresses a
 * character (`Message ${persona.name}`). `label` stays "Ask anything", so the
 * accessible name does not move when the placeholder does.
 */
const message = (): string => `Ask ${brand()}`;

/** The id the conversation's system turn is held under in the thread. */
const CAST = "cast";

/** The models that route a turn rather than name the one that answers it. */
const ROUTERS = new Set(["enso", "enso-auto", "hanzo/enso", "auto"]);

/** The id of the turn drawn in the thread when a turn is refused. */
const FAILED = "failed";

/**
 * The turns with the conversation's system turns first: the cast's, when it has
 * one, then what the app is (about.ts) — its agents, where a page it writes
 * shows, and to ask before a build nobody described. Neither is ever recorded:
 * a kept thread holds what was said (@hanzo/ai `useChat` records the question
 * and its answer), so a conversation reopened is seated afresh.
 */
function seated(turns: ChatMessage[], turn: string | null): ChatMessage[] {
  const rest = turns.filter((one) => one.id !== CAST && one.id !== ABOUT);
  const app: ChatMessage = { id: ABOUT, role: "system", content: about(brand(), TEAM) };
  return turn ? [{ id: CAST, role: "system", content: turn }, app, ...rest] : [app, ...rest];
}

/** An answer that came back with nothing in it. */
const blank = (one: ChatMessage): boolean =>
  one.role === "assistant" && !String(one.content ?? "").trim() && !one.tool_calls?.length;

/** What an unanswered question met: a refusal, an empty answer, or a stream that said nothing. */

/**
 * The agents a question speaks to: those it names, or the whole cast when it
 * names nobody — the rule the cast's brief gives the model (cast.tsx `brief`).
 */
export function addressed(question: string, cast: string[]): string[] {
  const named = cast.filter((name) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(question),
  );
  return named.length ? named : cast;
}

/**
 * Which kind of refusal a failed turn met, read off the platform's own codes:
 * the caller's wallet (`insufficient_balance`, the ai service's spend check), a visitor's
 * spent free messages (`public_allowance_spent`), or a model provider that did
 * not answer (`providers_exhausted`, or any 5xx that is not the balance lookup).
 */
export function refusalOf(error: Error): { wallet: boolean; visitor: boolean; provider: boolean } {
  const status = (error as { status?: unknown }).status;
  const body = (error as { body?: unknown }).body as { code?: unknown; error?: { code?: unknown } } | null | undefined;
  const codes = [body?.code, body?.error?.code, (error as { code?: unknown }).code].filter(
    (one): one is string => typeof one === "string",
  );
  const has = (code: string) => codes.includes(code);
  return {
    wallet: has("insufficient_balance"),
    visitor: has("public_allowance_spent"),
    provider:
      !has("balance_unavailable") &&
      !has("usage_unavailable") &&
      !has("insufficient_balance") &&
      (has("providers_exhausted") || (typeof status === "number" && status >= 500)),
  };
}

/** What the server said about a failure, folded under its plain line. */
function Why({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <YStack gap="$1">
      <XStack
        render="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        cursor="pointer"
        self="flex-start"
        px="$1.5"
        py="$0.5"
        rounded="$2"
        hoverStyle={{ bg: "$hover" }}
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
        $max-sm={{ minH: 44, items: "center" }}
      >
        <Text fontSize="$2" color="$soft">
          {t(open ? "Hide details" : "Details")}
        </Text>
      </XStack>
      {open ? (
        <Text fontSize="$2" color="$soft">
          {text}
        </Text>
      ) : null}
    </YStack>
  );
}

/** Subtle monochrome hover/focus-reveal actions for a user message: copy, edit, branch, share, and more options. */
function UserTurnActions({
  text,
  turnId,
  onEdit,
  canEdit,
  onBranch,
  onShare,
  onQuote,
}: {
  text: string;
  turnId?: string;
  onEdit?: () => void;
  canEdit: boolean;
  onBranch?: () => void;
  onShare?: () => void;
  onQuote?: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => (turnId ? isBookmarked(turnId) : false));

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!text.trim()) return null;

  const copyContent = (content: string, message: string) => {
    void navigator.clipboard?.writeText(content).then(
      () => {
        setCopied(true);
        toast.success(message);
      },
      () => toast.error(t("Could not copy")),
    );
  };

  const btn = {
    items: "center" as const,
    justify: "center" as const,
    height: 26,
    minW: 26,
    px: "$1.5" as const,
    rounded: "$2" as const,
    cursor: "pointer" as const,
    bg: "transparent" as const,
    borderWidth: 1,
    borderColor: "transparent" as const,
    transition: "quickest" as const,
    hoverStyle: { bg: "$raised" as const, borderColor: "var(--border-strong)" as const },
    focusVisibleStyle: { outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: "var(--ring)" as const },
    "$max-sm": { minW: 44, minH: 44 },
  };

  return (
    <XStack
      data-slot="user-turn-actions"
      data-open={menuOpen || copied ? "true" : undefined}
      items="center"
      justify="flex-end"
      gap="$1"
      minH={28}
      pt="$1"
      opacity={copied || menuOpen ? 1 : 0}
      $group-hover={{ opacity: 1 }}
      focusWithinStyle={{ opacity: 1 }}
      $touchable={{ opacity: 1 }}
      $max-sm={{ opacity: 1 }}
      transition="quickest"
    >
      <XStack
        render="button"
        {...({ type: "button", title: copied ? t("Copied") : t("Copy") } as object)}
        data-slot="user-turn-copy"
        aria-label={copied ? t("Copied") : t("Copy message")}
        onClick={() => copyContent(text, t("Copied to clipboard"))}
        gap="$1"
        {...btn}
        bg={copied ? "$raised" : "transparent"}
        borderColor={copied ? "var(--border-strong)" : "transparent"}
      >
        {copied ? <Check size={13} color="var(--state-success)" aria-hidden /> : <Copy size={13} color="var(--muted-foreground)" aria-hidden />}
        {copied ? (
          <Text fontSize="$1" color="$ink">
            {t("Copied")}
          </Text>
        ) : null}
      </XStack>
      {canEdit && onEdit ? (
        <XStack
          render="button"
          {...({ type: "button", title: t("Edit") } as object)}
          data-slot="user-turn-edit"
          aria-label={t("Edit message")}
          onClick={onEdit}
          {...btn}
        >
          <Pencil size={13} color="var(--muted-foreground)" aria-hidden />
        </XStack>
      ) : null}
      {onBranch ? (
        <XStack
          render="button"
          {...({ type: "button", title: t("Branch chat from here") } as object)}
          data-slot="user-turn-branch"
          aria-label={t("Branch chat from here")}
          onClick={onBranch}
          {...btn}
        >
          <GitBranch size={13} color="var(--muted-foreground)" aria-hidden />
        </XStack>
      ) : null}
      {onShare ? (
        <XStack
          render="button"
          {...({ type: "button", title: t("Share") } as object)}
          data-slot="user-turn-share"
          aria-label={t("Share message")}
          onClick={onShare}
          {...btn}
        >
          <Share2 size={13} color="var(--muted-foreground)" aria-hidden />
        </XStack>
      ) : null}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <XStack
            render="button"
            {...({ type: "button", title: t("More options") } as object)}
            data-slot="user-turn-more"
            aria-label={t("More options")}
            {...btn}
          >
            <MoreHorizontal size={13} color="var(--muted-foreground)" aria-hidden />
          </XStack>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" minW={204} data-slot="user-turn-menu">
          <DropdownMenuItem onSelect={() => copyContent(text, t("Copied Markdown"))}>
            <XStack items="center" gap="$2">
              <Copy size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Copy as Markdown")}</Text>
            </XStack>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copyContent(stripMarkdown(text), t("Copied plain text"))}>
            <XStack items="center" gap="$2">
              <FileText size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Copy plain text")}</Text>
            </XStack>
          </DropdownMenuItem>
          {onQuote ? (
            <DropdownMenuItem onSelect={onQuote}>
              <XStack items="center" gap="$2">
                <Quote size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Quote in reply")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {canEdit && onEdit ? (
            <DropdownMenuItem onSelect={onEdit}>
              <XStack items="center" gap="$2">
                <Pencil size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Edit message")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onBranch || onShare ? <DropdownMenuSeparator /> : null}
          {onBranch ? (
            <DropdownMenuItem onSelect={onBranch}>
              <XStack items="center" gap="$2">
                <GitBranch size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Branch chat from here")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onShare ? (
            <DropdownMenuItem onSelect={onShare}>
              <XStack items="center" gap="$2">
                <Share2 size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Share…")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              if (exportMarkdownFile(text, "message.md")) {
                toast.success(t("Exported Markdown"));
              }
            }}
          >
            <XStack items="center" gap="$2">
              <Download size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Export as Markdown")}</Text>
            </XStack>
          </DropdownMenuItem>
          {turnId ? (
            <DropdownMenuItem
              onSelect={() => {
                const next = toggleBookmark(turnId, text);
                setBookmarked(next);
                toast.success(next ? t("Bookmarked message") : t("Removed bookmark"));
              }}
            >
              <XStack items="center" gap="$2">
                <Bookmark size={13} color={bookmarked ? "var(--foreground)" : "var(--muted-foreground)"} fill={bookmarked ? "currentColor" : "none"} aria-hidden />
                <Text fontSize="$2" color="$ink">{bookmarked ? t("Remove bookmark") : t("Bookmark")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </XStack>
  );
}

function plainTurnText(m: ChatMessage): string {
  if (typeof m.content === "string") {
    return m.role === "user" ? told(m.content).text : m.content;
  }
  if (Array.isArray(m.content)) {
    return words(m.content as Said);
  }
  return "";
}

/** Quiet monochrome hover/focus-reveal actions under every completed assistant response. */
function AssistantTurnActions({
  text,
  turnId,
  latest = false,
  canRegenerate,
  onRegenerate,
  onBranch,
  onShare,
  onQuote,
  onOpen,
  preview = false,
  onCreateBoardCard,
  onSchedule,
}: {
  text: string;
  turnId?: string;
  latest?: boolean;
  canRegenerate: boolean;
  onRegenerate?: () => void;
  onBranch?: () => void;
  onShare?: () => void;
  onQuote?: () => void;
  onOpen?: () => void;
  /** What `onOpen` opens is a page or a picture the answer wrote: the button says Preview, the name the model is told (about.ts). */
  preview?: boolean;
  onCreateBoardCard?: () => void;
  onSchedule?: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => (turnId ? isBookmarked(turnId) : false));

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!text.trim()) return null;

  const copyContent = (content: string, message: string) => {
    void navigator.clipboard?.writeText(content).then(
      () => {
        setCopied(true);
        toast.success(message);
      },
      () => toast.error(t("Could not copy")),
    );
  };

  const actionButton = {
    display: "flex" as const,
    items: "center" as const,
    justify: "center" as const,
    height: 26,
    minW: 26,
    px: "$1.5" as const,
    rounded: "$2" as const,
    cursor: "pointer" as const,
    bg: "transparent" as const,
    borderWidth: 1,
    borderColor: "transparent" as const,
    transition: "quickest" as const,
    hoverStyle: { bg: "$hover" as const, borderColor: "var(--border-strong)" as const },
    focusVisibleStyle: { outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: "var(--ring)" as const },
    $touchable: { minW: 44, minH: 44 },
    "$max-sm": { minW: 44, minH: 44 },
  };

  return (
    <XStack
      data-slot="assistant-turn-actions"
      data-open={menuOpen || copied ? "true" : undefined}
      items="center"
      justify="flex-start"
      gap="$1"
      minH={28}
      pt="$1"
      flexWrap="wrap"
      opacity={copied || menuOpen ? 1 : latest ? 0.65 : 0}
      hoverStyle={{ opacity: 1 }}
      $group-hover={{ opacity: 1 }}
      focusWithinStyle={{ opacity: 1 }}
      $touchable={{ opacity: 0.65 }}
      $max-sm={{ opacity: 0.65 }}
      transition="quickest"
    >
      <Box
        render={<button type="button" title={copied ? t("Copied") : t("Copy")} />}
        data-slot="assistant-turn-copy"
        aria-label={copied ? t("Copied") : t("Copy response")}
        onClick={() => copyContent(text, t("Copied to clipboard"))}
        {...actionButton}
        bg={copied ? "$hover" : "transparent"}
        borderColor={copied ? "var(--border-strong)" : "transparent"}
      >
        <XStack items="center" gap="$1">
          {copied ? (
            <Check size={13} color="var(--state-success)" aria-hidden />
          ) : (
            <Copy size={13} color="var(--muted-foreground)" aria-hidden />
          )}
          {copied ? (
            <Text fontSize="$1" color="$ink">
              {t("Copied")}
            </Text>
          ) : null}
        </XStack>
      </Box>
      {onBranch ? (
        <Box
          render={<button type="button" title={t("Branch chat from here")} />}
          data-slot="assistant-turn-branch"
          aria-label={t("Branch chat from here")}
          onClick={onBranch}
          {...actionButton}
        >
          <GitBranch size={13} color="var(--muted-foreground)" aria-hidden />
        </Box>
      ) : null}
      {onShare ? (
        <Box
          render={<button type="button" title={t("Share")} />}
          data-slot="assistant-turn-share"
          aria-label={t("Share response")}
          onClick={onShare}
          {...actionButton}
        >
          <Share2 size={13} color="var(--muted-foreground)" aria-hidden />
        </Box>
      ) : null}
      {canRegenerate && onRegenerate ? (
        <Box
          render={<button type="button" title={t("Regenerate")} />}
          data-slot="assistant-turn-regenerate"
          aria-label={t("Regenerate response")}
          onClick={onRegenerate}
          {...actionButton}
        >
          <RefreshCw size={13} color="var(--muted-foreground)" aria-hidden />
        </Box>
      ) : null}
      {onCreateBoardCard ? (
        <Box
          render={<button type="button" title={t("Create Board card")} />}
          data-slot="assistant-turn-board"
          aria-label={t("Create Board card")}
          onClick={onCreateBoardCard}
          {...actionButton}
        >
          <KanbanSquare size={13} color="var(--muted-foreground)" aria-hidden />
        </Box>
      ) : null}
      {onSchedule ? (
        <Box
          render={<button type="button" title={t("Schedule task")} />}
          data-slot="assistant-turn-schedule"
          aria-label={t("Schedule task")}
          onClick={onSchedule}
          {...actionButton}
        >
          <CalendarClock size={13} color="var(--muted-foreground)" aria-hidden />
        </Box>
      ) : null}
      {onOpen ? (
        <Box
          render={<button type="button" title={preview ? t("Preview") : t("Open in side panel")} />}
          data-slot="assistant-turn-open"
          data-preview={preview ? "" : undefined}
          aria-label={preview ? t("Preview") : t("Open in side panel")}
          onClick={onOpen}
          {...actionButton}
        >
          <XStack items="center" gap="$1">
            {preview ? (
              <Globe size={13} color="var(--foreground)" aria-hidden />
            ) : (
              <PanelRight size={13} color="var(--muted-foreground)" aria-hidden />
            )}
            <Text fontSize="$1" color={preview ? "$ink" : "$soft"} fontWeight={preview ? "600" : undefined}>
              {preview ? t("Preview") : t("Open")}
            </Text>
          </XStack>
        </Box>
      ) : null}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Box
            render={<button type="button" title={t("More options")} />}
            data-slot="assistant-turn-more"
            aria-label={t("More options")}
            {...actionButton}
          >
            <MoreHorizontal size={13} color="var(--muted-foreground)" aria-hidden />
          </Box>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" minW={212} data-slot="assistant-turn-menu">
          <DropdownMenuItem onSelect={() => copyContent(text, t("Copied Markdown"))}>
            <XStack items="center" gap="$2">
              <Copy size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Copy as Markdown")}</Text>
            </XStack>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copyContent(stripMarkdown(text), t("Copied plain text"))}>
            <XStack items="center" gap="$2">
              <FileText size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Copy plain text")}</Text>
            </XStack>
          </DropdownMenuItem>
          {onQuote ? (
            <DropdownMenuItem onSelect={onQuote}>
              <XStack items="center" gap="$2">
                <Quote size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Quote in reply")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onBranch || (canRegenerate && onRegenerate) || onShare ? <DropdownMenuSeparator /> : null}
          {onBranch ? (
            <DropdownMenuItem onSelect={onBranch}>
              <XStack items="center" gap="$2">
                <GitBranch size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Branch chat from here")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {canRegenerate && onRegenerate ? (
            <DropdownMenuItem onSelect={onRegenerate}>
              <XStack items="center" gap="$2">
                <RefreshCw size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Regenerate response")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onShare ? (
            <DropdownMenuItem onSelect={onShare}>
              <XStack items="center" gap="$2">
                <Share2 size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Share…")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onCreateBoardCard || onSchedule ? <DropdownMenuSeparator /> : null}
          {onCreateBoardCard ? (
            <DropdownMenuItem data-slot="assistant-turn-board" onSelect={onCreateBoardCard}>
              <XStack items="center" gap="$2">
                <KanbanSquare size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Create Board card")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {onSchedule ? (
            <DropdownMenuItem data-slot="assistant-turn-schedule" onSelect={onSchedule}>
              <XStack items="center" gap="$2">
                <CalendarClock size={13} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink">{t("Schedule task")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              if (exportMarkdownFile(text, "response.md")) {
                toast.success(t("Exported Markdown"));
              }
            }}
          >
            <XStack items="center" gap="$2">
              <Download size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$ink">{t("Export as Markdown")}</Text>
            </XStack>
          </DropdownMenuItem>
          {turnId ? (
            <DropdownMenuItem
              onSelect={() => {
                const next = toggleBookmark(turnId, text);
                setBookmarked(next);
                toast.success(next ? t("Bookmarked response") : t("Removed bookmark"));
              }}
            >
              <XStack items="center" gap="$2">
                <Bookmark size={13} color={bookmarked ? "var(--foreground)" : "var(--muted-foreground)"} fill={bookmarked ? "currentColor" : "none"} aria-hidden />
                <Text fontSize="$2" color="$ink">{bookmarked ? t("Remove bookmark") : t("Bookmark")}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </XStack>
  );
}

/**
 * THE PREVIEW, BY NAME, just above the message box on a phone: one labelled
 * press to the page the conversation last wrote. A fence's own file name
 * (`html index.html`) follows the word; a bare language (`html block`) does not.
 */
function PreviewButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  const { t } = useI18n();
  const file = name.includes(".") ? name : "";
  return (
    <XStack
      render="button"
      data-slot="composer-preview"
      aria-label={file ? t("Preview {name}", { name: file }) : t("Preview")}
      self="flex-start"
      maxW="100%"
      items="center"
      gap="$1.5"
      px="$3"
      minH={44}
      rounded={999}
      borderWidth={1}
      borderColor="var(--border-strong)"
      bg="var(--surface-card)"
      cursor="pointer"
      hoverStyle={{ bg: "$hover" }}
      focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
      onClick={onOpen}
    >
      <Globe size={14} color="var(--foreground)" aria-hidden />
      <Text fontSize="$2" fontWeight="600" color="$ink">
        {t("Preview")}
      </Text>
      {file ? (
        <Text fontSize="$2" color="$soft" numberOfLines={1} shrink={1} minW={0}>
          {file}
        </Text>
      ) : null}
    </XStack>
  );
}

/**
 * How long a turn may stream without a word before it is stopped and said to
 * have failed. Long enough for a model that reasons at High effort before it
 * writes, which streams no words while it does.
 */
const STALL = 300_000;

/**
 * How long a turn may go without a word or a thought before it says it is taking longer than
 * usual and offers Stop: long past a routed model's first word, long before `STALL`.
 */
const SLOW = 20_000;

/** Characters of a streaming reasoning trace a turn shows: its tail. */
const THOUGHT = 320;

/**
 * How long a send waits for a freshly attached file to have passages before it
 * goes without them. Long enough for a page or a short document to be read; a
 * large one keeps indexing, and the turn says it is not readable yet.
 */
const READ_WAIT = 45_000;

/** Files named the way a sentence lists them: in the reader's words through `t`, in English for the model. */
function names(list: readonly { name: string }[], t: Say = english): string {
  const all = list.map((f) => f.name);
  if (all.length < 2) return all[0] ?? "";
  return all.length === 2
    ? t("{first} and {second}", { first: all[0]!, second: all[1]! })
    : t("{first}, {second} and {more} more", { first: all[0]!, second: all[1]!, more: all.length - 2 });
}

/** Why the files had no passages to give, from what the index last said of each. */
function unread(list: readonly WorkFile[]): string | undefined {
  const parts = list.map((f) =>
    f.status === "stored"
      ? `${f.name} is kept but not indexed${f.error ? `: ${f.error}` : ""}`
      : f.status === "failed"
        ? `${f.name} could not be indexed${f.error ? `: ${f.error}` : ""}`
        : f.status !== "ready"
          ? `${f.name} is still being indexed`
          : null,
  );
  const said = parts.filter(Boolean).join("; ");
  return said || undefined;
}

/** The files a turn carries that are indexed less than whole, and why. */
function partly(list: readonly WorkFile[]): string | undefined {
  const parts = list.filter((f) => f.note).map((f) => `${f.name}: ${f.note!.replace(/\n/g, " ")}`);
  return parts.length ? parts.join("; ") : undefined;
}

/** How far a file has got, in a word or two, in the reader's words. */
function progress(state: Held["state"], sent: number, f: WorkFile | undefined, t: Say): string {
  if (state === "uploading") return t("{percent}%", { percent: Math.floor(sent * 100) });
  if (state === "queued") return t("queued");
  if (state === "indexing") {
    const word = f?.stage ? t(STAGE[f.stage]) : t("indexing");
    const at = f ? pct(f) : undefined;
    return at === undefined ? word : t("{stage} {percent}%", { stage: word, percent: at });
  }
  if (state === "ready" && f?.clipped) return t("ready, in part");
  return t(STATE[state]);
}

/** What each stage of a file's ingest is doing, in a word. */
const STAGE: Record<NonNullable<WorkFile["stage"]>, string> = {
  extract: phrase("reading"),
  toc: phrase("contents"),
  passages: phrase("passages"),
  graph: phrase("linking"),
  embed: phrase("vectors"),
};

/** A file's state where `progress` names it by the index's own word. */
const STATE: Record<Held["state"], string> = {
  uploading: phrase("uploading"),
  queued: phrase("queued"),
  indexing: phrase("indexing"),
  ready: phrase("ready"),
  stored: phrase("stored"),
  failed: phrase("failed"),
};

/** How a file is drawn: a picture, a PDF's tile, or a chip. Read off its type, else its name, since a store may answer with neither. */
function kindOf(name: string, type: string): "image" | "pdf" | "file" {
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(name)) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  return "file";
}

// SIGNED ADDRESSES FOR PICTURES, by workspace file: a list of turns mounts and
// remounts its chips, and asking the store each time would be a request per
// picture per redraw. Kept for less than a signature lives (the store's are
// five minutes), so a chip mounted later reads a fresh one; a picture already
// drawn keeps its pixels whatever becomes of its address.
const signed = new Map<string, { at: number; got: Promise<string> }>();
const SIGNED_FOR = 4 * 60_000;

function signedOf(api: Api, id: string, file?: WorkFile): Promise<string> {
  const kept = signed.get(id);
  if (kept && Date.now() - kept.at < SIGNED_FOR) return kept.got;
  const got = (file?.bucket && file.key ? Promise.resolve(file) : fileOf(api, id)).then((f) => download(api, f.bucket, f.key));
  signed.set(id, { at: Date.now(), got });
  got.catch(() => signed.delete(id));
  return got;
}

/**
 * Where a picture's thumbnail reads from: the bytes on this machine where this
 * document holds them (the held file's object URL, which outlives its send),
 * else a signed address for the workspace's copy — a file taken from Drive, or
 * a turn read back after a reload. '' until there is one.
 */
function usePicture(on: boolean, href: string, id: string | undefined, file: WorkFile | undefined): string {
  const api = useAi();
  const near = on ? href || (id ? localOf(id) : "") : "";
  const [far, setFar] = useState("");
  const bucket = file?.bucket;
  useEffect(() => {
    if (!on || near || !id) return;
    let live = true;
    signedOf(api, id, file).then(
      (url) => live && setFar(url),
      () => {},
    );
    return () => {
      live = false;
    };
    // The file's record moves with every stage of its ingest; its address does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, near, id, bucket, api]);
  return near || far;
}

/** Edge of a picture's or a PDF's thumbnail, in px. */
const THUMB = 48;

/**
 * One file put into a message.
 *
 * A PICTURE SHOWS ITSELF and a PDF shows a tile, each with its name and size
 * beside it; any other kind is a chip of its name. Nothing is filled behind
 * them: a hairline on whatever they sit on, so a file reads alike over the
 * composer and inside a turn's bubble, on a light page and a dark one. A second
 * fill on the bubble's was the darker grey that read as a stain. The word for
 * how far a file has got shows only while it is getting there — a picture of
 * the file already says it is attached — and `data-state` keeps the index's own
 * word for whoever reads it.
 *
 * Pressing one opens it beside the conversation (`onOpen`).
 */
function Chip({
  name,
  type,
  size,
  state,
  sent,
  file,
  picture,
  onOpen,
  onRemove,
  onRetry,
  onSave,
  announce = false,
}: {
  name: string;
  type: string;
  size: number;
  state: Held["state"];
  sent: number;
  file?: WorkFile;
  /** The picture's address, or '' — none yet, or not a picture. */
  picture: string;
  onOpen: () => void;
  onRemove?: () => void;
  /** Sends it up again, on a file whose upload failed. */
  onRetry?: () => void;
  /** Keeps it in the reader's Library. */
  onSave?: () => Promise<unknown>;
  /** On the composer, a failure is announced as it happens; in a sent turn it is only read. */
  announce?: boolean;
}) {
  const { t, dir } = useI18n();
  const kind = kindOf(name, type);
  const bad = state === "failed";
  const why = state === "failed" || state === "stored" ? file?.error : file?.note;
  // A picture the browser cannot draw (HEIC, a lapsed signature) falls back to its glyph.
  const [broken, setBroken] = useState("");
  const word = state === "ready" ? (file?.clipped ? t("in part") : "") : progress(state, sent, file, t);
  // Each part keeps its own order in right-to-left text: a size or a percent is not reordered with the words around it.
  const meta = [kind === "pdf" ? "PDF" : "", size > 0 ? weigh(size) : "", word]
    .filter(Boolean)
    .map((part) => (dir === "rtl" ? isolate(part) : part))
    .join(" \u00b7 ");
  const remove = (
    <>
      {onRetry ? (
        <XStack
          render="button"
          aria-label={t("Retry {name}", { name })}
          data-slot="retry"
          onClick={onRetry}
          items="center"
          gap="$1"
          px="$1.5"
          py="$1"
          rounded="$10"
          shrink={0}
          cursor="pointer"
          hoverStyle={{ bg: "$hover" }}
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
        >
          <RefreshCw size={12} aria-hidden />
          <Text fontSize="$1" color="$ink">
            {t("Retry")}
          </Text>
        </XStack>
      ) : null}
      {onSave ? <Keep name={name} onSave={onSave} /> : null}
      {onRemove ? (
        <Box
          render="button"
          aria-label={t("Remove {name}", { name })}
          onClick={onRemove}
          p="$1"
          rounded="$10"
          shrink={0}
          cursor="pointer"
          hoverStyle={{ bg: "$hover" }}
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
        >
          <X size={12} aria-hidden />
        </Box>
      ) : null}
    </>
  );
  const marks = {
    role: "listitem",
    "data-slot": "file-chip",
    "data-state": state,
    "data-kind": kind,
    "data-stage": file?.stage ?? "",
  } as object;
  // WHY IT FAILED IS READ, NOT HOVERED: a title is all a phone never shows. A failed file says
  // its reason under its row, beside its Retry and Remove; any other note stays its title.
  const said = bad && why ? why : "";
  const titled = !said && why ? { title: why } : null;
  const shell = said ? {} : { ...marks, ...titled };
  const framed = (row: React.ReactNode) =>
    said ? (
      <YStack {...marks} gap="$1" maxW="100%" minW={0} {...(kind === "file" ? { self: "center" } : null)} $sm={{ maxW: kind === "file" ? 320 : 280 }}>
        {row}
        <Text {...(announce ? { role: "alert" } : null)} data-slot="file-why" fontSize="$1" color={BAD} paddingInlineStart="$2.5">
          {said}
        </Text>
      </YStack>
    ) : (
      row
    );

  if (kind === "file")
    return framed(
      <XStack {...shell} self="center" items="center" gap="$1" paddingInlineEnd={onRemove ? "$1" : "$2.5"} rounded="$10" borderWidth={1} borderColor="$edge" hoverStyle={{ borderColor: "var(--border-strong)" }} maxW="100%" minW={0} $sm={{ maxW: 320 }}>
        <XStack
          render="button"
          aria-label={t("Open {name}", { name })}
          onClick={onOpen}
          items="center"
          gap="$1.5"
          paddingInlineStart="$2.5"
          py="$1"
          minW={0}
          cursor="pointer"
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
        >
          <Paperclip size={12} aria-hidden color="var(--muted-foreground)" />
          <Text fontSize="$2" color="$ink" numberOfLines={1}>
            {name}
          </Text>
          {meta ? (
            <Text fontSize="$1" color={bad ? BAD : "$soft"} numberOfLines={1} shrink={0}>
              {meta}
            </Text>
          ) : null}
        </XStack>
        {remove}
      </XStack>,
    );

  const drawn = kind === "image" && picture && broken !== picture;
  const Glyph = kind === "pdf" ? FileText : ImageMark;
  return framed(
    <XStack {...shell} items="center" gap="$1" p="$1" paddingInlineEnd={onRemove ? "$1" : "$2.5"} rounded="$4" borderWidth={1} borderColor="$edge" hoverStyle={{ borderColor: "var(--border-strong)" }} maxW="100%" minW={0} $sm={{ maxW: 280 }}>
      <XStack
        render="button"
        aria-label={t("Open {name}", { name })}
        onClick={onOpen}
        items="center"
        gap="$2"
        minW={0}
        cursor="pointer"
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
      >
        <YStack
          data-slot="file-thumb"
          width={THUMB}
          height={THUMB}
          shrink={0}
          rounded="$3"
          overflow="hidden"
          items="center"
          justify="center"
          gap="$0.5"
          borderWidth={drawn ? 0 : 1}
          borderColor="$borderColor"
        >
          {drawn ? (
            <View
              render={<img src={picture} alt="" loading="lazy" decoding="async" onError={() => setBroken(picture)} />}
              width="100%"
              height="100%"
              objectFit="cover"
              display="block"
            />
          ) : (
            <>
              <Glyph size={18} aria-hidden color="var(--muted-foreground)" />
              {kind === "pdf" ? (
                <Text fontSize={9} fontWeight="600" letterSpacing={0.5} color="$soft">
                  PDF
                </Text>
              ) : null}
            </>
          )}
        </YStack>
        {/* `text` because a button centres what it holds; a name and its size read from the line's start. */}
        <YStack minW={0} gap="$0.5">
          <Text fontSize="$2" color="$ink" numberOfLines={1} text="start">
            {name}
          </Text>
          {meta ? (
            <Text fontSize="$1" color={bad ? BAD : "$soft"} numberOfLines={1} text="start">
              {meta}
            </Text>
          ) : null}
        </YStack>
      </XStack>
      {remove}
    </XStack>,
  );
}

/**
 * "Save to Library" on a file the reader put into the conversation: pressed, it
 * keeps the file in their Library and says so; a refusal is its title.
 */
function Keep({ name, onSave }: { name: string; onSave: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [wrong, setWrong] = useState("");
  const label = state === "saved" ? t("{name} is in your Library", { name }) : wrong || t("Save {name} to Library", { name });
  return (
    <Box
      render="button"
      aria-label={label}
      {...({ title: label } as object)}
      data-slot="keep"
      data-state={state || (wrong ? "failed" : "")}
      aria-disabled={state !== ""}
      onClick={() => {
        if (state) return;
        setState("saving");
        setWrong("");
        onSave().then(
          () => setState("saved"),
          (e: unknown) => {
            setState("");
            setWrong((e as Error)?.message || t("{name} was not saved.", { name }));
          },
        );
      }}
      p="$1"
      rounded="$10"
      shrink={0}
      cursor="pointer"
      opacity={state === "saving" ? 0.5 : 1}
      hoverStyle={{ bg: "$hover" }}
      focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
    >
      {state === "saved" ? <Check size={12} aria-hidden /> : <LibraryMark size={12} aria-hidden color={wrong ? BAD : undefined} />}
    </Box>
  );
}

/** A file held for the next message: uploading, then indexing, then ready. */
function HeldChip({ one, onOpen, onRemove, onRetry, onSave }: { one: Held; onOpen: (m: Mark) => void; onRemove: () => void; onRetry?: () => void; onSave?: (url: string, id: string) => Promise<unknown> }) {
  const live = useWorkFile(one.file?.id);
  const file = live ?? one.file;
  const state = one.state === "uploading" ? one.state : (file?.status ?? one.state);
  const picture = usePicture(kindOf(one.name, one.type) === "image", one.href, file?.id, file);
  // The mark the column's Sources row opens for the same file, so both open it alike.
  const mark: Mark = { id: one.id, name: one.name, kind: kindOf(one.name, one.type) === "image" ? "image" : "file", href: one.href || picture || undefined, file: file?.id, mime: one.type };
  return (
    <Chip
      name={one.name}
      type={one.type}
      size={one.size}
      state={state}
      sent={one.sent}
      file={file ?? (one.error ? ({ error: one.error } as WorkFile) : undefined)}
      picture={picture}
      onOpen={() => onOpen(mark)}
      onRemove={onRemove}
      onRetry={onRetry}
      announce
      // Its bytes are on this machine until the upload lands, and are kept by the workspace file it became.
      onSave={onSave && one.href ? () => onSave(one.href, file?.id ?? one.id) : undefined}
    />
  );
}

/** A file a sent turn carried, as the index says of it now. */
function TurnChip({ f, onOpen, onSave }: { f: FileRef; onOpen: (m: Mark) => void; onSave?: (url: string, id: string) => Promise<unknown> }) {
  const api = useAi();
  const live = useWorkFile(f.id);
  const picture = usePicture(kindOf(f.name, f.type) === "image", "", f.id, live);
  const mark: Mark = { id: f.id, name: f.name, kind: kindOf(f.name, f.type) === "image" ? "image" : "file", href: picture || undefined, file: f.id, mime: f.type };
  // The bytes on this machine where this document still holds them, else the workspace's copy.
  const save = onSave ? async () => onSave(localOf(f.id) || (await signedOf(api, f.id, live)), f.id) : undefined;
  return <Chip name={f.name} type={f.type} size={f.size} state={live?.status ?? "ready"} sent={1} file={live} picture={picture} onOpen={() => onOpen(mark)} onSave={save} />;
}

/** A question that carried files: its words, the files put into it, and those read again. */
function Carried({
  text,
  attached,
  reused,
  onOpen,
  onSave,
}: {
  text: string;
  attached: FileRef[];
  reused: FileRef[];
  onOpen: (m: Mark) => void;
  onSave?: (url: string, id: string, f: FileRef) => Promise<unknown>;
}) {
  const { t } = useI18n();
  return (
    <YStack gap="$2" data-slot="turn-files">
      {text ? <Prose text={text} a2uiReadOnly /> : null}
      {attached.length ? (
        <XStack gap="$1.5" flexWrap="wrap" role="list" aria-label={t("Files in this message")}>
          {attached.map((f) => (
            <TurnChip key={f.id} f={f} onOpen={onOpen} onSave={onSave ? (url, id) => onSave(url, id, f) : undefined} />
          ))}
        </XStack>
      ) : null}
      {reused.length ? (
        <Text fontSize="$1" color="$soft">
          {t("Read again: {files}", { files: reused.map((f) => `${f.name} (${weigh(f.size)})`).join(", ") })}
        </Text>
      ) : null}
    </YStack>
  );
}

/**
 * The conversation. One component for a visitor and for an account.
 *
 * `anonymous` opens on Enso Auto and offers only what the free lane can
 * answer, because listing a paid model to someone with no balance is an offer
 * that fails at send. Everything else — the transcript, the composer — is
 * identical, which is the point: signing in later changes the models on the
 * menu, not the conversation.
 */
/**
 * WHAT THE SUGGESTIONS ARE MADE FROM, in full, under @hanzo/build's own line and its Turn off: exactly
 * what `useSuggestions` sends Hanzo's model to write them (suggest.ts `inputs` and `seed`). Off, nothing
 * is sent, and @hanzo/build's own line offers the way back on: the one switch is its `turn`.
 */
function Suggested() {
  const { t } = useI18n();
  return (
    <Text data-slot="suggested" fontSize="$1" color="$soft" px="$3">
      {t(
        "To write these, a Hanzo model is sent your recent chat titles; Board issue and pull request titles, each with its repository and first line; your Dev run titles, repositories and branches; your automations’ names with their last result or first line; your Library file names; and your name, work, role, whether you use Hanzo alone or with a team, and your custom instructions.",
      )}
    </Text>
  );
}

/**
 * "Add from library": the person's newest Library items, one press each to hold it for THIS
 * conversation's next message (keep.ts `holdItem`, the road the Library's "Use in Chat" takes).
 * Chat never leaves for the Library page to do it.
 */
function FromLibrary({ target, open, onOpenChange, onPick }: { target: Target; open: boolean; onOpenChange: (open: boolean) => void; onPick: (item: Item) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [next, setNext] = useState("");
  const [wrong, setWrong] = useState("");
  const read = useCallback(
    (cursor = "") =>
      library(target, { q: q.trim() || undefined, cursor: cursor || undefined, limit: 50 }).then(
        (page) => {
          setItems((was) => (cursor ? [...(was ?? []), ...page.data] : page.data));
          setNext(page.next);
        },
        (e: unknown) => setWrong(e instanceof Error && e.message ? e.message : t("Your Library could not be read.")),
      ),
    [target, q, t],
  );
  // Read on open, and again as the search rests (the Library narrows it, so every item is reachable).
  useEffect(() => {
    if (!open) return;
    setWrong("");
    const soon = setTimeout(() => void read(), q ? 250 : 0);
    return () => clearTimeout(soon);
  }, [open, read, q]);
  useEffect(() => {
    if (!open) {
      setQ("");
      setItems(null);
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent maxW={480} width="calc(100vw - 24px)" gap="$3" data-slot="from-library">
        <DialogTitle>{t("Add from library")}</DialogTitle>
        <Input data-slot="from-library-search" aria-label={t("Search your Library")} placeholder={t("Search your Library")} value={q} onChangeText={setQ} />
        {wrong ? (
          <Text role="alert" fontSize="$2" color={BAD}>
            {wrong}
          </Text>
        ) : items === null ? (
          <Text role="status" fontSize="$2" color="$soft">
            {t("Reading your Library…")}
          </Text>
        ) : !items.length ? (
          <Text fontSize="$2" color="$soft">
            {q.trim() ? t("Nothing in your Library matches.") : t("Nothing is in your Library yet.")}
          </Text>
        ) : (
          <YStack maxH={360} overflowY="auto" overflowX="hidden" gap="$1">
            {items.map((item) => (
              <XStack
                key={item.id}
                render="button"
                data-slot="from-library-item"
                onClick={() => onPick(item)}
                items="center"
                gap="$2"
                p="$2"
                rounded="$3"
                cursor="pointer"
                hoverStyle={{ bg: "$hover" }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                $max-sm={{ minH: 44 }}
              >
                <FileText size={14} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$2" color="$ink" numberOfLines={1} shrink={1} minW={0}>
                  {item.name}
                </Text>
              </XStack>
            ))}
            {next ? (
              <Button size="sm" variant="outline" self="flex-start" $max-sm={{ minH: 44 }} onPress={() => void read(next)}>
                {t("Show more")}
              </Button>
            ) : null}
          </YStack>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Thread({
  placeholder = message(),
  initial,
  anonymous = false,
  settled = true,
  heading,
}: {
  placeholder?: string;
  initial?: string;
  anonymous?: boolean;
  settled?: boolean;
  /** The empty transcript's heading. `null` renders none — for a host page that
   *  already carries an `<h1>` of its own. */
  heading?: string | null;
}) {
  /**
   * The model, and WHO decides it.
   *
   * A state initialiser read the `anonymous` flag ONCE, on the first render —
   * which is the render before hydration settles, where `anonymous` is always
   * false — so a visitor sent on a model the composer beside them did not name,
   * because a state initialiser cannot see a value that arrives later.
   *
   * A CHOICE, or the identity. `null` is "nobody has chosen", which is a
   * different fact from either model and the only one that can defer to a flag
   * that settles after mount. Picking from the menu still wins, permanently.
   */
  // THE MODEL AND THE EFFORT are the one choice Chat and Dev share
  // (@hanzo/build `useMind`): the catalog from `GET /v1/models` and what the
  // reader kept, changed from the composer's chip or from Settings.
  const { t, format } = useI18n();
  const target = useMemo(() => ({ api: api(), token: bearer, org: org() }), [anonymous]); // eslint-disable-line react-hooks/exhaustive-deps
  // THE PLAN decides what the chip may offer: Free answers from the free lane
  // alone, so it opens there and lists the rest as upgrades (@hanzo/build).
  const catalog = useRef<Model[]>([]);
  const planUsage = useLimits(!anonymous, org(), (id) => nameOf(id, catalog.current));
  const { limits, notice, reload: reread } = planUsage;
  // A host's own engine (`configure({ local })`) answers a signed-out turn with its own models, listed in the
  // catalog it serves at the gateway's address: every one is offered, none is the free lane's Enso.
  const hosted = anonymous && Boolean(where().local);
  const mind = useMind(target, anonymous ? (hosted ? undefined : "free") : limits?.plan, anonymous ? undefined : topUp);
  catalog.current = mind.models;
  // Chat's effort is its own (six steps, sent as `reasoning_effort`); a
  // pick of one Dev offers too moves Dev's, where it is made, and opening Chat
  // never resets Dev's.
  const [chatPrefs, setChatPrefs] = useChatPreferences();
  const [devMode] = useDevMode();
  // HANZO CHOOSES the skills, agents and personas a message needs (chosen.ts, issue 314) unless the
  // person preloads instead; signed out there is nothing to ask Kai with.
  const choosing = !anonymous && chatPrefs.bring !== "preload";
  const [sidebarClosed] = useKept('hanzo.build.rail', false);
  const ai = useAi();
  const opened = useOpen();
  const { thread: open, open: reopen, agents: cast, openAgent, seat, emptied, aside, showAside, showSettings } = opened;
  // What the conversation carries beside its words (@hanzo/build `useCarry`):
  // the skills picked from `+`, what Hanzo remembers and the mode, said at the
  // end of the conversation's system turn so every request carries them.
  // What the plugins act on — the draft and the files held for the next message —
  // read when they act, so it is lent through a ref filled further down.
  const lent = useRef<{ draft: string; setDraft: (x: string) => void; attach: (f: File[]) => void }>({ draft: "", setDraft: () => {}, attach: () => {} });
  const carry = useCarry(target, open ?? "", (tab) => go(app(`-/customize/${tab}`)), {
    get draft() {
      return lent.current.draft;
    },
    setDraft: (x) => lent.current.setDraft(x),
    attach: (f) => lent.current.attach(f),
    go: follow,
  }, CHAT_MODES);
  useEffect(() => {
    const wantedMode = chatPrefs.approvalMode || "auto";
    if (!anonymous && carry.mode.value !== wantedMode) {
      carry.mode.set(wantedMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatPrefs.approvalMode, anonymous]);
  const agentShelf = useAgentShelf();
  // The opening greets the person by the first word of their display name, capitalised ("Good to see you, Z. What’s next?").
  // A username is a handle, not a name: without a display name the greeting has none.
  // The name is the stored token's, the one every request carries, and it follows
  // that token — but only while the token is live. A stored token past its expiry
  // is not a person to greet: it names whoever it named when it was minted, and
  // the pane went on greeting them (hanzo-inc/app issue 441). A live token that
  // names the wrong person is not a greeting bug — that is the sign-in/session
  // defect, and no code here can tell whose token it is.
  const signedAs = anonymous ? null : greeted();
  const firstName = useMemo(() => (signedAs ? given(named()?.display ?? "") : ""), [signedAs]);
  // Private / forgetful mode: an ephemeral conversation kept in memory only, never saved to server history.
  const [forgetful, setForgetful] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  useEffect(() => {
    ensureChatComposerStyles();
  }, []);
  // Up to three things worth doing next, from the person's own activity (@hanzo/build), which it
  // sends Hanzo's model to write them; the opening says what (`Suggested`). Whether it does is the
  // account's preference, which useSuggestions reads itself and `hints.turn` alone writes. A
  // guest has no token, and with none @hanzo/build reads nothing and asks nothing.
  const hints = useSuggestions(target);
  // THE HEADER'S ⋯ IS THE ROW'S MENU (thread.tsx): rename, pin, share, its
  // link, a new tab, archive and delete, kept by the server. A conversation not
  // in the list yet (just begun, or archived) has no menu until it is.
  const listing = useThreadList(false, open);
  const mine = open ? listing.threads.find((t) => t.id === open) : undefined;
  const alone = useMemo(() => new Map(mine ? [[mine.id, mine]] : []), [mine]);
  // The conversation's key in `pane.ts`, the one the column beside it reads.
  const at = conversation(opened);
  // The first of them: what a surface that addresses one person reads.
  const withWhom = cast[0] ?? null;
  // THE SIDE PANEL (@hanzo/build `Panel`), the one Dev's runs open too: shut
  // until the reader opens it or a preview lands (`see`, a link that frames),
  // kept per conversation with its tabs, so a chat opens as it was left and
  // never as the last chat was. The header's Panel button and ⌘. move it.
  const media = useMedia();
  // Inside App's window on a phone, the window already ends where the keyboard begins (view.ts).
  const fitted = useContext(Followed);
  const [talkBox, setTalkBox] = useState<HTMLElement | null>(null);
  const talkRef = useCallback((el: unknown) => setTalkBox(el instanceof HTMLElement ? el : null), []);
  const findThreadScroller = useCallback(
    (root: HTMLElement) => root.querySelector<HTMLElement>('[data-slot="thread"]'),
    [],
  );
  const scrollAnchor = useThreadScrollAnchor(talkBox, at, findThreadScroller);
  const wide = media.lg;
  const [panel, setPanel] = usePanel(`chat:${at}`, false, wide);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const dockSummary = Boolean(wide && aside === null);
  const deck = useDeck(`chat:${at}`, SEED);
  // The org's sites, which an empty tab suggests.
  const sites = useSites();
  useKey(() => setPanel(!panel));
  // On a laptop the frame's column is the panel's; a close from the frame (its
  // edge pulled shut, the shell's own control) comes back into `panel`.
  useEffect(() => {
    if (wide) showAside(panel ? "tasks" : null);
  }, [panel, wide, showAside]);
  const wasAside = useRef(aside);
  useEffect(() => {
    if (wide && wasAside.current !== aside) {
      if (aside === null && panel) setPanel(false);
      else if (aside !== null && !panel) setPanel(true);
    }
    wasAside.current = aside;
    // Answers the frame's moves only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aside]);
  const savedA2UI = useSyncExternalStore(
    subscribeA2UILibrary,
    () => listSavedA2UI(),
    emptySavedA2UISnapshot,
  );
  const [activeA2UI, setActiveA2UI] = useState<ActiveA2UI | null>(null);
  const a2uiVersionRef = useRef(0);
  const inspectA2UI = useCallback(
    (info: { payload: string; title: string; savedId?: string }) => {
      a2uiVersionRef.current += 1;
      const title = info.title.trim() || inferA2UITitle(info.payload);
      setActiveA2UI({
        payload: info.payload,
        title,
        savedId: info.savedId,
        version: a2uiVersionRef.current,
      });
      deck.open({ kind: A2UI_KIND, title });
      setPanel(true);
    },
    [deck, setPanel],
  );
  const openedA2UIRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const requestedId = new URLSearchParams(window.location.search).get("a2ui");
    if (!requestedId || openedA2UIRef.current === requestedId) return;
    const saved = getSavedA2UI(requestedId);
    if (!saved) return;
    openedA2UIRef.current = requestedId;
    inspectA2UI({ payload: saved.payload, title: saved.name, savedId: saved.id });
    try {
      const next = new URL(window.location.href);
      next.searchParams.delete("a2ui");
      window.history.replaceState(null, "", `${next.pathname}${next.search}${next.hash}`);
    } catch {
      /* ignore history errors in restricted environments */
    }
  }, [inspectA2UI]);
  const saveA2UI = useCallback(
    (info: { id?: string; name?: string; title?: string; payload: string }) => {
      const saved = saveA2UIComponent({
        id: info.id,
        name: info.name ?? info.title,
        payload: info.payload,
        sourceConversationId: at,
      });
      setActiveA2UI((cur) =>
        cur && (cur.savedId === saved.id || cur.payload === info.payload)
          ? { ...cur, savedId: saved.id, title: saved.name, payload: saved.payload }
          : cur,
      );
      toast.success(t("Saved component {name}", { name: saved.name }));
      return saved;
    },
    [at, t],
  );

  /** What an answer wrote, open in the panel as a page or interactive A2UI workbench. */
  const see = useCallback(
    (a: Artifact) => {
      if (isA2UIBlockName(a.name)) {
        inspectA2UI({ payload: a.body, title: inferA2UITitle(a.body, a.name) });
        return;
      }
      deck.open({ kind: PAGE, title: a.name, body: a.body, type: a.mime });
      setPanel(true);
    },
    [deck, inspectA2UI, setPanel],
  );
  const [lightbox, setLightbox] = useState<{ name: string; url: string; mime?: string } | null>(null);
  const downloadLightbox = useCallback(() => {
    if (!lightbox?.url || typeof document === "undefined") return;
    const link = document.createElement("a");
    link.href = lightbox.url;
    link.download = lightbox.name || "image";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [lightbox]);

  /**
   * OPENS A FILE A MESSAGE CARRIES: attached images open in a crisp full-clarity
   * lightbox Dialog; other files open as a page tab in the side panel (`look`).
   */
  const openFile = useCallback(
    (m: Mark) => {
      if (m.kind === "image") {
        const direct = m.href || (m.file ? localOf(m.file) : "");
        if (direct) {
          setLightbox({ name: m.name, url: direct, mime: m.mime });
          return;
        }
        if (m.file) {
          const fileId = m.file;
          setLightbox({ name: m.name, url: "", mime: m.mime });
          void signedOf(ai, fileId).then(
            (url) => setLightbox((cur) => (cur && cur.name === m.name && !cur.url ? { ...cur, url } : cur)),
            () => {
              setLightbox(null);
              toast.error(t("Could not load image preview"));
            },
          );
          return;
        }
      }
      void look(deck, m, ai);
      setPanel(true);
    },
    [deck, ai, setPanel, t],
  );
  /**
   * WHO YOU ARE TALKING TO, when it is somebody rather than the plain model.
   *
   * Pressing a name in the roster selected a RUN, which this pane never reads,
   * so the chat opened saying nothing about them. `agent` names them, the detail
   * carries their `instructions`, and those instructions ARE the attachment:
   * seeded as the thread's system turn they ride with every message on the wire,
   * so the reply comes back in their voice rather than the house one. No second
   * send path and no `preset` running parallel to `messages` — a conversation
   * already has a place for who is speaking, and this is it.
   */
  // THE COLUMN'S OWN LIST, because that is what draws the faces beside this
  // conversation. `useAgent` asks the API for one agent BY REF and an agent is
  // addressed here by the name a reader picked, so it answers null for every
  // row whose id is not its name — which is why the hero had no picture and no
  // sentence for an agent the column had just drawn a memoji for.
  const { agents: roster, loading: gathering } = useCrew();
  // THE HANDLE A NAME IS FILED UNDER. The cast holds the names a person reads
  // ("Dev"); the platform files a core member under its lower-case handle
  // ("dev"), so a read goes out under the org's own spelling.
  const handle = useCallback(
    (name: string) => (Array.isArray(roster) ? roster : []).find((one) => one.name.toLowerCase() === name.toLowerCase())?.name ?? name,
    [roster],
  );
  const { agent: read, loading: reading } = useAgent(withWhom && !gathering ? handle(withWhom) : null);
  // THIS agent's record only: the hook keeps the last agent's row while it reads
  // the next, so a row whose name is not the one in the conversation is not theirs.
  const persona = read && withWhom && read.name?.toLowerCase() === withWhom.toLowerCase() ? read : null;
  // Until the record answers, the model they are pinned to is unknown, so a send
  // waits for it rather than going out on the reader's own model.
  const resolving = Boolean(withWhom) && (gathering || reading);
  const resolvingNow = useRef(resolving);
  resolvingNow.current = resolving;
  // THE CAST'S FACES, by name: what the column's own list says each one looks
  // like, which is what the header, the hero and a reply's byline all draw.
  const faces = useMemo(() => {
    const rows = Array.isArray(roster) ? roster : [];
    return Object.fromEntries(cast.map((name) => [name, rows.find((one) => one.name.toLowerCase() === name.toLowerCase())]));
  }, [roster, cast]);
  const mate = withWhom ? faces[withWhom] : undefined;
  // ONE SPELLING PER AGENT. A core member is named as hanzoai/personas names
  // them whatever the org's handle ("des" is Des, `called`); any other agent is
  // named as the org spells it, so a face pressed before the org's agents arrive
  // is named again once they do, and its row, picture and brief are the org's.
  useEffect(() => {
    const rows = Array.isArray(roster) ? roster : [];
    const named = cast.map((name) => called(rows.find((one) => one.name.toLowerCase() === name.toLowerCase())?.name ?? name));
    if (named.some((name, i) => name !== cast[i])) seat(named);
  }, [roster, cast, seat]);
  // WHO A REPLY MAY NAME: the cast, the org's agents and the house crew. A turn
  // said while someone was in the conversation stays split by speaker after they leave.
  const known = useMemo(
    () => [...new Set([...cast, ...(Array.isArray(roster) ? roster.map((one) => called(one.name)) : []), ...HOUSE])],
    [cast, roster],
  );
  // EVERYONE ELSE IN THE CONVERSATION. `useAgent` reads the first by ref; the rest are
  // read here once each and kept, so a member who steps out and back in does
  // not cost a second read. A name the platform does not hold reads null and
  // falls to what the cast says of them.
  const [briefs, setBriefs] = useState<Record<string, string | null>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const name of cast) {
      const ref = handle(name);
      if (name === withWhom || asked.current.has(ref)) continue;
      asked.current.add(ref);
      ai.agents
        .get(ref)
        .then((found) => setBriefs((all) => ({ ...all, [name]: found?.instructions?.trim() || null })))
        .catch(() => {
          asked.current.delete(ref);
          setBriefs((all) => ({ ...all, [name]: null }));
        });
    }
  }, [ai, cast, withWhom, handle]);
  // THE SYSTEM TURN: one brief as it is, or the whole cast. The org's row
  // speaks for an agent it holds — the cloud keeps a core member's row in step
  // with hanzoai/personas, and an agent the org made under the same name keeps
  // its own brief — and a core member the org holds no row for speaks as
  // hanzoai/personas writes them (`speaksOf`), so a visitor pressing Sci
  // gets Sci rather than the house model.
  const brief = useMemo(
    () =>
      castBrief(
        cast.map((name) => ({
          name,
          says: (name === withWhom ? persona?.instructions?.trim() : briefs[name]) || speaksOf(name) || null,
        })),
      ),
    [cast, withWhom, persona?.instructions, briefs],
  );
  // AN AGENT BRINGS ITS OWN MODEL. It is a field on the row, so choosing one
  // for them would be answering a question they have already answered. The
  // default for plain chats lives in Settings, so this pane has no second model
  // control that can drift from it.
  //
  // NAMED, THEN CHECKED AGAINST WHAT THE GATEWAY SERVES. `enso` is the house
  // router and the right preference, but a deployment carrying a different
  // catalogue does not answer to it — and an unserved name reaches the agents
  // round as a completion for a model nobody has, which the round returns as a
  // bare "not found", after it has already recorded the question. `served`
  // keeps the house name where it is served and otherwise falls to the first
  // model that is, so a conversation on any catalogue can be spoken to.
  // A SPEECH MODEL NEVER ANSWERS A CHAT TURN. The catalog lists the
  // transcriber and the voice beside the chat models; one that names its
  // outputs and names no text (`chats`) is neither offered nor fallen back to.
  const isHouseModel = (m: Model) => {
    const id = (m.id || '').toLowerCase();
    const family = (m.family || '').toLowerCase();
    return id.startsWith('enso') || id.startsWith('zen') || id.startsWith('kai') ||
           family.startsWith('enso') || family.startsWith('zen') || family.startsWith('kai') ||
           m.class === 'ours';
  };
  const teamAi = useTeamModels(!anonymous);
  const baseListed = useMemo(() => mind.models.filter(chats), [mind.models]);
  const listed = useMemo(() => {
    if (!teamAi.models.length) return baseListed;
    const seen = new Set(baseListed.map((m) => m.id));
    return [...baseListed, ...teamAi.models.filter((m) => !seen.has(m.id))];
  }, [baseListed, teamAi.models]);
  const filteredListed = useMemo(() => {
    if (hosted) return baseListed.filter((m) => m.id !== ENSO);
    if (chatPrefs.allowThirdPartyModels) return listed;
    const houseModels: Model[] = [];
    const connectedModels: Model[] = [];
    for (const m of baseListed) {
      if (isHouseModel(m) || m.id === ENSO) {
        houseModels.push(m);
      } else if (isConnectedProviderModel(m, teamAi.connectedProviders)) {
        connectedModels.push(m);
      }
    }
    const merged = [...houseModels, ...connectedModels];
    const seen = new Set(merged.map((m) => m.id));
    for (const m of teamAi.models) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    return merged;
  }, [baseListed, listed, hosted, chatPrefs.allowThirdPartyModels, teamAi.connectedProviders, teamAi.models]);
  const models = filteredListed;
  // EVERY MODEL THE GATEWAY LISTS is offered here, through the one picker, and
  // read from the catalog's own fields (`parseModels`): its class, its family.
  // A premium model is picked for THIS conversation and never remembered as
  // the default (`useMind`), so the next chat starts on what was kept. An
  // agent's own model is sent as it is named; the gateway says which model
  // answered (`servedBy`).
  const rowOf = (id: string) => listed.find((m) => m.id === id);
  const wanted = mind.model;
  // A model the catalog lists is sent as picked, whatever it answers with; only
  // a name the catalog does not list falls to one that converses (`served`).
  const sent = anonymous && !hosted ? ENSO : wanted;
  // A host's engine is asked only for models its own catalog lists, never the router the catalog may also carry.
  const offered = (id: string) => (hosted ? models : listed).some((m) => m.id === id);
  const model = persona?.model || (offered(sent) ? sent : served(models, sent));
  // The model a host's engine is asked for: one its catalog lists, and the one the reader picked.
  const localModel = useRef<string | undefined>(undefined);
  localModel.current = hosted && offered(model) ? model : undefined;
  // THE PLAN'S USAGE (lib/limits.ts), kept current by every chat answer's
  // headers and read again whenever a send settles, below. The pane draws no
  // bars and no near note — those live on Settings → Usage. It says something
  // only once the reader is turned away: a reply answered from a free model, or
  // a refusal.
  const held = paidPlan(limits);
  const alreadyEnso = model === ENSO || model.startsWith("enso") || rowOf(model)?.family === "enso";
  const redundantEnso = Boolean(
    notice &&
      ((alreadyEnso && notice.reason === "paid_plan_required") ||
        (!notice.refused &&
          !spends(notice.reason) &&
          (alreadyEnso || notice.reason === "paid_plan_required" || notice.fallback?.startsWith("enso")))),
  );
  const pause = notice && (notice.fallback || notice.refused) && !redundantEnso ? notice : null;
  // EVERY MODEL IS CHOSEN, never asked for: one the plan does not cover still
  // picks, and the gateway answers it with the policy's refusal or from Enso,
  // which the pane then shows. A turn the gateway refuses `plan_required`
  // opens the upgrade, titled with the model.
  const free = useFree(!anonymous) && !held;
  const [ask, setAsk] = useState<Ask | null>(null);
  // WEB SEARCH, for this conversation: its turns carry the web tools, so lib/web.ts searches the
  // web before the model is asked. Only Enso and Zen turns are looked up, so only they offer it.
  const [web, setWeb] = useState(false);
  const searches = !anonymous && house(rowOf(model)?.family);
  // KEEPING THE CONVERSATION is the reader's account, not this pane's choice:
  // the store is per-org, so a signed-in reader has somewhere for it to go and
  // an anonymous one does not. `thread` names the conversation being continued
  // — the Recent they opened — so a reply lands in it rather than beside it.
  const chat = useChat({
    model,
    keep: !anonymous && !forgetful,
    // THE PILL THAT WAS CUT READ A SETTING NOTHING SET, and that was the right
    // reason to cut it. This is the other half: `params` is forwarded to the
    // completion, so the effort chosen on the bar rides the request. An
    // upstream that does not read `reasoning_effort` answers as it would have,
    // the way it does for `temperature`.
    // THE LIVE WEB rides a signed-in turn on an Enso or Zen model while Web search or Deep
    // research is on: the two web tools mark the turn, and the client's fetch (lib/web.ts) looks
    // it up before the model is asked and asks without them. Deep research looks up the turns
    // that need the web; Web search, which the person asked for, every turn (`tool_choice:
    // "required"`), save one carrying their files or a picture, whose words never leave.
    params: {
      stream_options: { include_usage: true },
      reasoning_effort: chatPrefs.effort || 'auto',
      ...(searches && (web || carry.gear.gear.research) ? { tools: WEB, ...(web ? { tool_choice: "required" as const } : {}) } : {}),
    },
    ...(open ? { thread: open } : {}),
    onError: (e) => {
      // A billing refusal's ways are the banner over the composer, Upgrade to
      // continue first, so only a model the plan lacks opens the plans here.
      const needs = billed(e) ? null : planRequired(e);
      if (needs && free) setAsk({ ...needs, model: nameOf(model, listed) });
    },
  });
  const { send, set, error, thread: kept } = chat;

  // THE BANNER'S WORDS AND WAYS (lib/limits `paused`): usage reached, when it
  // resets, and the ways on; the failed turn says the same words whether or
  // not the banner is drawn. Try again later puts away this one refusal in
  // this conversation: it is keyed by the conversation and its last turn, so
  // the next send, refused again, shows it again.
  const spent = pause ? paused(pause, limits, (id) => nameOf(id, listed), Date.now(), t, format) : null;
  const [shut, setShut] = useState<string | null>(null);
  const which = pause ? `${kept ?? open ?? ""}:${chat.messages[chat.messages.length - 1]?.id ?? ""}` : null;
  const banner = which !== shut ? spent : null;
  const isUsageLimitReached = Boolean(pause && (spends(pause.reason) || !pause.reason) && !uncapped(limits));
  const [needMoreUsageOpen, setNeedMoreUsageOpen] = useState(false);
  const [simulatedResetAt, setSimulatedResetAt] = useState<string | null>(null);
  const seenUsageLimit = useRef<string | null>(null);
  // The choice opens once for the turn that was turned away, and never while a turn is in flight.
  // It is keyed by the reader's turn, not the last message: the answer to a retry after credits are
  // on is a new last message, and it must not reopen what that retry settled.
  const askedTurn = pause ? `${kept ?? open ?? ""}:${[...chat.messages].reverse().find((m) => m.role === "user")?.id ?? ""}` : null;
  useEffect(() => {
    if (isUsageLimitReached && !chat.streaming && askedTurn && which !== shut && seenUsageLimit.current !== askedTurn) {
      seenUsageLimit.current = askedTurn;
      setNeedMoreUsageOpen(true);
    }
  }, [isUsageLimitReached, chat.streaming, askedTurn, which, shut]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onNeedMore = (ev: Event) => {
      const detail = (ev as CustomEvent<{ resetsAt?: string }>).detail;
      if (detail?.resetsAt) setSimulatedResetAt(detail.resetsAt);
      setNeedMoreUsageOpen(true);
    };
    const onHash = () => {
      if (window.location.hash === "#need-more-usage") setNeedMoreUsageOpen(true);
    };
    onHash();
    window.addEventListener("hanzo:need-more-usage", onNeedMore);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hanzo:need-more-usage", onNeedMore);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);
  // A reset that comes while the banner stands is said when it comes: no time already passed.
  const [ticks, tick] = useState(0);
  useEffect(() => {
    const wait = Date.parse(pause?.resets_at ?? "") - Date.now();
    if (!(wait > 0)) return;
    const id = setTimeout(() => tick((n) => n + 1), Math.min(wait, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [pause?.resets_at, ticks]);

  // Threads THIS pane opened by writing them. Their transcript is already on
  // the screen — it is what was just said — so the restore below has nothing to
  // fetch for one, and fetching anyway would race a live conversation to
  // replace it with the server's copy mid-sentence.
  const written = useRef(new Set<string>());
  // Web search is the conversation's: another one opened, or a new chat, starts without it; the
  // one this pane just wrote down (minted from the new chat) keeps it.
  useEffect(() => {
    if (!open || !written.current.has(open)) setWeb(false);
  }, [open, emptied]);
  // The cast each thread last recorded, by thread, as the names joined.
  const recorded = useRef(new Map<string, string>());

  // A conversation that has just been written down becomes the OPEN one, so the
  // rail marks the conversation the reader is standing in. Only on the mint, which is
  // `kept` changing: when the reader opens another Recent, `open` moves first and
  // `kept` follows it a render later (the hook takes `thread` in an effect), and
  // reopening the stale `kept` then sent the two chasing each other until React
  // stopped the page (React error 185).
  const minted = useRef(kept);
  useEffect(() => {
    if (kept === minted.current) return;
    minted.current = kept;
    if (kept && kept !== open) {
      written.current.add(kept);
      reopen(kept);
      // THE SERVER TITLES A THREAD FROM ITS FIRST TURN, block and all: a turn
      // that carried files or a plugin's words is renamed to the words alone.
      const first = chat.messages.find((m) => m.role === "user");
      const read = first ? told(words(first.content as Said)) : null;
      if (read?.carried) void ai.threads.update(kept, { title: read.text.trim().slice(0, 80) || t("Files") }).catch(() => {});
    }
  }, [kept, open, reopen]); // eslint-disable-line react-hooks/exhaustive-deps

  // The thread's turns, replaced wholesale or through an updater. `set` is the
  // hook's own state setter, so it takes either.
  const apply = useRef(set as React.Dispatch<React.SetStateAction<ChatMessage[]>>);
  apply.current = set as React.Dispatch<React.SetStateAction<ChatMessage[]>>;

  // THE CONVERSATION'S SYSTEM TURN: who is in the conversation (`roster`), then how each
  // of them talks. It is the first turn every request carries and it follows the cast, so
  // pressing a face adds them to the conversation that is open rather than
  // starting another; the turns already said stay where they are.
  const turn = useMemo(
    () => [castTurn(cast, brief), carry.text, choosing ? personas(cast) : ""].filter(Boolean).join("\n\n") || null,
    [cast, brief, carry.text, choosing],
  );
  const turnNow = useRef(turn);
  turnNow.current = turn;
  const castNow = useRef(cast);
  castNow.current = cast;
  useEffect(() => {
    apply.current((held) => seated(held, turn));
  }, [turn]);

  // A NEW CONVERSATION holds the cast's turn and nothing else: on arrival, on
  // "New chat" (`emptied` counts the presses, so a press on an empty conversation still
  // lands), and when the open thread is left for none.
  useEffect(() => {
    if (open) return;
    apply.current(seated([], turnNow.current));
  }, [open, emptied]);

  // A RECENT THAT OPENS. `threads.get` answers null for an id this caller may
  // not read — the route replies 200 with no messages rather than 404 — so an
  // empty transcript is read as absent instead of drawn as a real but blank
  // conversation. The last roster turn it holds names its cast, which is seated
  // as it arrives; a thread that never recorded one has nobody in it.
  //
  // Its own effect, apart from the cast's turn: a character arriving while the
  // read is out must not abort it.
  useEffect(() => {
    if (!open) return;
    // Our own. The turns are on the screen already.
    if (written.current.has(open)) return;
    const stop = new AbortController();
    void ai.threads
      .get(open, { signal: stop.signal })
      .then((found) => {
        const turns = (found?.messages ?? []).map((m, i) => ({
          // A store row always has an id; a turn without one is keyed by its place.
          id: m.id || `${open}#${i}`,
          role: m.role as ChatMessage["role"],
          content: m.content,
        }));
        let names: string[] = [];
        for (const one of turns) {
          const held = one.role === "system" ? rosterOf(one.content) : null;
          if (held) names = held;
        }
        recorded.current.set(open, names.join("\n"));
        // The cast already seated keeps its briefs; another is seated by name
        // and its briefs follow as they are read.
        const same = names.join("\n") === castNow.current.join("\n");
        seat(names);
        apply.current(
          seated(
            turns.filter((one) => !(one.role === "system" && rosterOf(one.content))),
            same ? turnNow.current : castTurn(names, null),
          ),
        );
      })
      .catch(() => apply.current(seated([], turnNow.current)));
    return () => stop.abort();
  }, [ai, open, seat]);

  // WHO IS IN THE CONVERSATION IS KEPT WITH IT. A thread records its cast as a
  // roster turn when it is first written down with somebody in it, and again
  // whenever the cast changes; reopening it — after a reload, on another
  // device — seats the same faces. The briefs are not recorded: they are read
  // fresh from the agents each time the cast is seated.
  useEffect(() => {
    if (!open || anonymous) return;
    const now = cast.join("\n");
    const was = recorded.current.get(open);
    if (was === now) return;
    // A thread read back from the store is seated by the read above; until it
    // lands there is nothing to compare against.
    if (was === undefined && !written.current.has(open)) return;
    recorded.current.set(open, now);
    if (was === undefined && cast.length === 0) return;
    void ai.threads.record([{ role: "system", content: rosterLine(cast) }], open).catch(() => {
      recorded.current.delete(open);
    });
  }, [ai, open, cast, anonymous]);

  // `send` is read through a ref and NEVER through a dependency array. Its
  // identity changes on every `setMessages` — `useChat` closes over `messages` —
  // so an effect depending on it re-runs after each streamed token.
  const latest = useRef(send);
  latest.current = (text: string) => send(text);

  // THE COMPOSER'S DRAFT IS HELD HERE, so an arriving question can be typed into
  // it. `Chat` owns a draft of its own and spreads `composer` after it, so
  // passing value/onChange/onSend takes that ownership over rather than fighting
  // it.
  const [draft, setDraft] = useDraft(at);
  const signInWithDraft = useCallback(
    (target: string = LOGIN) => {
      const active = draft.trim() || lastSubmittedPromptRef.current.trim();
      enterAnonSignIn(target, active);
    },
    [draft],
  );
  // FILES WITH THE NEXT MESSAGE, held by `pane.ts` for this conversation: the
  // paperclip, a drop anywhere on the pane, a paste into the field and the
  // column's `+` all go through its one `hold`, so the chips here and the rows
  // under Sources are one list. Each goes to the org's workspace and is indexed
  // there; the turn carries it by reference (lib/attach), with the passages
  // read from it for the question.
  const { held: files, refused: turnedAway } = usePane(at);
  const via = useMemo<Via>(() => ({ api: ai, org: anonymous ? null : org() }), [ai, anonymous]);
  lent.current = { draft, setDraft, attach: (f) => void hold(at, f, via) };
  // "Use in Chat" from the Library: `?attach=<item>` holds it for the next message.
  useAttach(at, via);
  // "Add from library" in `+`: the picker over this conversation, open or shut.
  const [picking, setPicking] = useState(false);
  // "Schedule this": the prompt the dialog opens on, or null while it is shut.
  const [plan, setPlan] = useState<string | null>(null);
  const [anonPluginsOpen, setAnonPluginsOpen] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string }>).detail;
      if (detail?.text) setDraft(detail.text);
    };
    const onPlugins = () => setAnonPluginsOpen(true);
    window.addEventListener("hanzo:anon-prompt", onPrompt);
    window.addEventListener("hanzo:anon-plugins", onPlugins);
    return () => {
      window.removeEventListener("hanzo:anon-prompt", onPrompt);
      window.removeEventListener("hanzo:anon-plugins", onPlugins);
    };
  }, []);
  // A file the reader keeps from this conversation goes to their Library under it.
  const keepOne = useCallback(
    (url: string, id: string, name: string, type: string) => keepFile(ai, { id, name, type, url, thread: kept ?? open }),
    [ai, kept, open],
  );
  // What the send is waiting on — uploads landing, the files being read — said
  // over the field, and the reason a second press does nothing meanwhile.
  const [preparing, setPreparing] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  useSeed(open ? initial : undefined, setDraft);
  // Layer 4 cross-surface continuity: consume Design → Chat handoff if present.
  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? window.sessionStorage.getItem("hanzo.handoff.chat") : null;
      if (!raw) return;
      window.sessionStorage.removeItem("hanzo.handoff.chat");
      const parsed = JSON.parse(raw) as { prompt?: string } | null;
      if (parsed?.prompt?.trim()) setDraft(parsed.prompt.trim());
    } catch {
      // Ignore malformed handoff payloads.
    }
  }, [setDraft]);

  const chatHost = useHost();
  // BOARD IS THE HOST SITE'S PAGE, not one of the app's. A window of its own has no such page, so
  // there it opens only through the one way out (lib/outward), and only where the site is another
  // origin; an address of the window's own would land on nothing, so it is not offered.
  // It loads in this window: the desktop has no handler for a new one, so a tab would open nothing.
  const windowed = useWindowed();
  const board = site("/board");
  const openBoard = !windowed ? () => visit(chatHost.router, "/board") : /^https?:\/\//.test(board) ? () => outward(board) : null;

  const createBoardCardFromTurn = useCallback(
    (turnText: string) => {
      const firstLine = turnText
        .split("\n")
        .map((line) => line.replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim())
        .find(Boolean);
      const cardTitle = firstLine
        ? firstLine.length > 72
          ? `${firstLine.slice(0, 71).trimEnd()}…`
          : firstLine
        : t("Follow-up from Chat");
      // The first board the server names; a card is not filed on a stand-in.
      void boardHome(ai)
        .then((key) => {
          if (!key) return void toast.error(t("No board yet"));
          return openBoardCard(ai, key, {
            title: cardTitle,
            description: turnText.slice(0, 1200),
            status: "todo",
            labels: ["chat"],
          }).then((card) => {
            if (card.local) return void toast.error(t("Saved on this device only"));
            toast.success(t("Added to Board"), openBoard ? { action: { label: t("Open Board"), onClick: openBoard } } : undefined);
          });
        })
        .catch(() => toast.error(t("Could not add to Board")));
    },
    [ai, openBoard, t],
  );

  const [anonBusy, setAnonBusy] = useState(false);
  const [anonGateOpen, setAnonGateOpen] = useState(false);
  const anonCountRef = useRef(0);
  // The anonymous send in flight, and whether its reader pressed Stop: the send is one request, not a stream the chat hook holds.
  const anonRequest = useRef<AbortController | null>(null);
  const anonStopped = useRef(false);
  const stopAnon = useCallback(() => {
    anonStopped.current = true;
    anonRequest.current?.abort();
  }, []);
  const sendAnon = useCallback(async (rawText: string, attached: readonly Part[] = []) => {
    const clean = (rawText || "").trim();
    if (!clean) return;
    try {
      sessionStorage.setItem("hanzo.build.prompt", clean);
      const shortTitle = clean.length > 48 ? `${clean.slice(0, 47).trimEnd()}…` : clean;
      sessionStorage.setItem("hanzo.anon.thread_title", shortTitle);
      window.dispatchEvent(new CustomEvent("hanzo:anon-thread", { detail: { title: shortTitle } }));
    } catch {}
    // A host's own engine (`configure({ local })`) is not the free lane: no turn limit, no gate.
    const local = where().local
    const asked = local ? continued(turns.current, clean, (said) => SILENT.has(said) || said.startsWith(LOCAL_FAILED), attached) : []
    if (!local && anonCountRef.current >= MAX_ANON_TURNS) {
      const uId = `u-anon-gate-${Date.now()}`;
      apply.current((held) => [...held, { id: uId, role: "user", content: clean }]);
      setAnonGateOpen(true);
      return;
    }
    anonCountRef.current += 1;
    const turnNum = anonCountRef.current;
    const uId = `u-anon-${Date.now()}-${turnNum}`;
    const aId = `a-anon-${Date.now()}-${turnNum}`;
    apply.current((held) => [
      ...held,
      { id: uId, role: "user", content: attached.length ? [{ type: "text", text: clean }, ...attached] : clean },
      { id: aId, role: "assistant", content: "…" },
    ]);
    setAnonBusy(true);
    let replyText = "";
    let dropped = false;
    let why = "";
    anonStopped.current = false;
    const controller = new AbortController();
    anonRequest.current = controller;
    // The gateway is given a minute; a host's own engine (a slow on-device model) is not cut off.
    const timer = local ? 0 : window.setTimeout(() => controller.abort(), 60000);
    try {
      if (local) {
        replyText = (await local.chat({ messages: asked, model: localModel.current, signal: controller.signal })).trim();
      } else {
        const res = await fetch("https://api.hanzo.ai/v1/chat/public", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: "enso", messages: [{ role: "user", content: clean }] }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const raw = data?.choices?.[0]?.message?.content?.trim();
          if (raw) {
            replyText = raw.replace(/\n*NEXT:\s*\S+\s*$/i, "").trim();
          }
        }
      }
    } catch (e) {
      dropped = true;
      // A host's engine says why it would not answer: the turn says it too.
      if (local) why = (e instanceof Error ? e.message : String(e)).trim();
    }
    window.clearTimeout(timer);
    if (anonStopped.current) {
      // Stopped before an answer: the turn says so, and Regenerate asks it again.
      apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: STOPPED } : m)));
      setAnonBusy(false);
      return;
    }
    if (!replyText) {
      // No answer came back: say so, never a made-up reply. A refusal asks for a sign-in; a dropped connection is retried.
      apply.current((held) =>
        held.map((m) => (m.id === aId ? { ...m, content: local ? (why ? `${LOCAL_FAILED}\n\n${why}` : LOCAL_FAILED) : dropped ? DROPPED : NO_ANSWER } : m)),
      );
      setAnonBusy(false);
      if (!dropped && !local) setAnonGateOpen(true);
      return;
    }
    const wordsList = replyText.split(" ");
    let idx = 0;
    await new Promise<void>((resolve) => {
      const step = () => {
        // Stop ends the reveal where it stands.
        if (anonStopped.current) {
          resolve();
          return;
        }
        idx = Math.min(wordsList.length, idx + 4);
        const slice = wordsList.slice(0, idx).join(" ");
        apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: slice } : m)));
        if (idx < wordsList.length) {
          window.setTimeout(step, 22);
        } else {
          resolve();
        }
      };
      step();
    });
    setAnonBusy(false);
    if (!local && turnNum >= MAX_ANON_TURNS) {
      window.setTimeout(() => setAnonGateOpen(true), 450);
    }
  }, []);
  // THE TOUR (`?tour=<scene>`): the pane plays a scripted conversation through its own
  // composer and transcript for a signed-out reader — hanzo.ai's hero frames it — and the
  // first keystroke or send of their own stops it. The scripted turns are pushed whole, so
  // none of them counts against the free lane's turns.
  const cue = useMemo(() => (anonymous && typeof window !== "undefined" ? cueOf(window.location.search) : null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const tour = useTour(cue, anonymous && settled, {
    type: (text) => setDraft(text),
    said: (turns) => apply.current(() => turns as ChatMessage[]),
    busy: setAnonBusy,
  });

  // DICTATION through Hanzo's own ear: the mic records and each pause is
  // posted to /v1/audio/transcriptions (`zen-scribe`), and what was said lands
  // AFTER what the draft already held (`useDictation`) — a pause between two
  // sentences never loses the first. `speech()` defaults to the Hanzo gateway
  // and `base()` is the one place a host is read from, so pointing a local
  // cloud at one points both. The token is the reader's own — the package never
  // invents a credential — and a refusal is worn by `<Voice/>`, never passed off
  // as a transcript.
  const { token } = useIamToken();
  const ear = useMemo(() => speech({ ...base(), ...(token ? { token } : { public: true }) }), [token]);
  // The language dictation listens in: the person's own (Settings › General), or the browser's.
  const [spoken, speakIn] = useLanguage(target);
  const voice = useVoice({ speech: ear, ...(spoken ? { language: spoken } : {}), ...useDictation(draft, setDraft) });

  // TALK MODE: a hands-free conversation on Hanzo's realtime socket, /v1/voice.
  // The mic streams up, the answer streams back as speech with its words in
  // `talk.reply`, and talking over it stops it. Its own conversation, so its
  // turns are drawn above the composer rather than posted into the thread.
  const talk = useTalk({ ...base(), ...(token ? { token } : {}), org: org() ?? undefined });

  // WHILE THE MIC IS OPEN, A FINISHED REPLY IS READ ALOUD by the platform's
  // voice, through the conversation's own mouth so speaking over it stops it.
  // A reply from the cast is read part by part, each in its speaker's cast voice.
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (wasStreaming.current && !chat.streaming && voice.open) {
      const msgs = chat.messages;
      const lastMsg = msgs[msgs.length - 1];
      if (lastMsg && lastMsg.role === "assistant" && typeof lastMsg.content === "string") {
        const parts = cast.length > 1 ? speakers(lastMsg.content, cast) : [{ who: withWhom, text: lastMsg.content }];
        // A part spoken over ends the reading rather than handing on to the next.
        void (async () => {
          for (const part of parts) {
            const said = cleanForSpeech(part.text);
            if (said && !(await voice.say(said, voiceOf(part.who ?? withWhom ?? undefined)))) break;
          }
        })();
      }
    }
    wasStreaming.current = chat.streaming;
  }, [chat.streaming, voice.open, voice.say, chat.messages, withWhom, cast]);

  // A SEND THAT WAITS ONE RENDER. `send` closes over the turns it was rendered
  // with, so a send that first tidies the thread is held here and made from the
  // next render, where the tidied turns are the ones it sends.
  const [queued, setQueued] = useState<string | null>(null);
  useEffect(() => {
    if (queued === null || resolving) return;
    setQueued(null);
    void latest.current(queued);
  }, [queued, resolving]);
  const streaming = useRef(false);
  streaming.current = chat.streaming;
  const turns = useRef(chat.messages);
  turns.current = chat.messages;
  // The conversation's last question as its person wrote it: what the header's
  // Schedule… opens on.
  const lastAsked = () => questionOf(turns.current as Turn[]);

  /**
   * WHAT EACH UNANSWERED QUESTION WAS TOLD, by the question's own turn id: the
   * refusal it met, or that its answer came back empty, or that it streamed
   * nothing until `STALL`. A question with no entry here and no answer after it
   * — a thread read back from the store — is still said to have gone unanswered.
   */
  const [failures, setFailures] = useState<Record<string, Failed>>({});
  const note = useCallback((failed: Failed) => {
    const id = [...turns.current].reverse().find((m) => m.role === "user")?.id;
    if (id) setFailures((all) => ({ ...all, [id]: failed }));
  }, []);
  useEffect(() => {
    if (error && !chat.streaming) note({ error });
  }, [error, chat.streaming, note]);

  // ZERO-LOST-WORK WALLET REFUSAL RECOVERY: when credits run out, restore the
  // failed prompt back into the composer draft and show a 1-click recovery strip.
  const lastSubmittedPromptRef = useRef("");
  const handledWalletErrorRef = useRef<Error | null>(null);
  const [walletRecovery, setWalletRecovery] = useState<{ error: Error; prompt: string } | null>(null);
  useEffect(() => {
    setWalletRecovery(null);
  }, [open, emptied]);
  useEffect(() => {
    if (!error || chat.streaming) return;
    if (!refusalOf(error).wallet) return;
    if (handledWalletErrorRef.current === error) return;
    handledWalletErrorRef.current = error;
    const lastUserTurn = [...turns.current].reverse().find((m) => m.role === "user");
    const fallbackPrompt = lastUserTurn ? plainTurnText(lastUserTurn).trim() : "";
    const failedPrompt = lastSubmittedPromptRef.current.trim() || fallbackPrompt;
    if (failedPrompt) {
      setDraft((current) => (current.trim() ? current : failedPrompt));
    }
    setWalletRecovery({ error, prompt: failedPrompt });
  }, [error, chat.streaming, setDraft]);
  const switchModelFromRecovery = useCallback(() => {
    if (!alreadyEnso && models.some((m) => m.id === ENSO)) {
      mind.pick(ENSO);
      toast.success(t("Switched to {model}", { model: nameOf(ENSO, listed) }));
      setWalletRecovery(null);
      return;
    }
    if (openModelPicker()) return;
    const alt = models.find((m) => m.id !== model);
    if (alt) {
      mind.pick(alt.id);
      toast.success(t("Switched to {model}", { model: nameOf(alt.id, listed) }));
      setWalletRecovery(null);
    }
  }, [alreadyEnso, models, mind, listed, model, t]);
  // EVERY SEND THAT SETTLES re-reads the plan's limits: a stream that ended, a
  // stop, or a refusal — a 429 for a spent window included, which is read
  // again on the pass that delivers it. An error with no stream before it
  // still counts, so a refusal raised before the first frame is not missed.
  const counting = useRef(false);
  useEffect(() => {
    if (chat.streaming) {
      counting.current = true;
      return;
    }
    if (!counting.current && !error) return;
    counting.current = false;
    reread();
  }, [chat.streaming, error, reread]);
  const wasBusy = useRef(false);
  // Stop pressed during this answer: an answer it left empty is the person's stop, not the model's silence.
  const stopping = useRef(false);
  // The stall timer stopped this answer: its own note stands, never "answered with nothing".
  const stalling = useRef(false);
  useEffect(() => {
    const held = turns.current[turns.current.length - 1];
    const left = stalling.current ? null : ended({ was: wasBusy.current, streaming: chat.streaming, error, blank: Boolean(held && blank(held)), stopping: stopping.current });
    if (left) note(left);
    if (!chat.streaming) {
      stopping.current = false;
      stalling.current = false;
    }
    wasBusy.current = chat.streaming;
  }, [chat.streaming, error, note]);

  /**
   * Sends a question. A new question takes any empty answer off the thread
   * first, because an upstream may refuse a request carrying an assistant turn
   * with nothing in it. `again` names an unanswered question to ask once more:
   * it leaves its place in the thread and is asked at the end, so it is asked
   * once and not twice.
   */
  const [deviceBusy, setDeviceBusy] = useState(false);
  const deviceRequest = useRef<AbortController | null>(null);
  const deviceStopped = useRef(false);
  const stopDevice = useCallback(() => {
    deviceStopped.current = true;
    deviceRequest.current?.abort();
  }, []);
  const sendDevice = useCallback(
    async (rawText: string, modelId: string) => {
      const clean = (rawText || "").trim();
      if (!clean) return;
      const parsed = parseDeviceModelId(modelId);
      if (!parsed) return;
      const history = continued(turns.current, clean, (said) => SILENT.has(said));
      const uId = `u-dev-${Date.now()}`;
      const aId = `a-dev-${Date.now()}`;
      apply.current((held) => [
        ...held,
        { id: uId, role: "user", content: clean },
        { id: aId, role: "assistant", content: "…" },
      ]);
      setDeviceBusy(true);
      deviceStopped.current = false;
      const controller = new AbortController();
      deviceRequest.current = controller;
      let streamed = "";
      try {
        const reply = await streamDeviceChat({
          apiBase: api(),
          token: bearer(),
          org: org(),
          modelId,
          deviceName: teamAi.deviceNames.get(parsed.deviceId),
          messages: history,
          signal: controller.signal,
          onDelta: (chunk) => {
            streamed += chunk;
            apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: streamed } : m)));
          },
        });
        if (deviceStopped.current && !streamed) {
          apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: STOPPED } : m)));
        } else if (!reply && !streamed) {
          apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: NO_ANSWER } : m)));
        }
      } catch (e) {
        if (deviceStopped.current) {
          if (!streamed) apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: STOPPED } : m)));
        } else {
          const msg = e instanceof Error && e.message ? e.message : t("Device is offline — pick another model or reconnect the device");
          apply.current((held) => held.map((m) => (m.id === aId ? { ...m, content: msg } : m)));
          toast.error(msg);
        }
      } finally {
        if (deviceRequest.current === controller) deviceRequest.current = null;
        setDeviceBusy(false);
      }
    },
    [t, teamAi.deviceNames],
  );

  const speak = useCallback((text: string, again?: string, attached?: readonly Part[]) => {
    if (!text) return;
    scrollAnchor.onSubmit();
    // Activation: the first question this browser asks (a retry is not one).
    if (!again) first("chat_message");
    if (anonymous) {
      void sendAnon(text, attached);
      return;
    }
    if (parseDeviceModelId(model)) {
      if (again) {
        apply.current((held) => held.filter((one) => one.id !== again && !blank(one)));
        setFailures((all) => {
          const { [again]: _gone, ...rest } = all;
          return rest;
        });
      }
      void sendDevice(text, model);
      return;
    }
    if (!streaming.current && (again || resolvingNow.current || turns.current.some(blank))) {
      apply.current((held) => held.filter((one) => one.id !== again && !blank(one)));
      if (again)
        setFailures((all) => {
          const { [again]: _gone, ...rest } = all;
          return rest;
        });
      setQueued(text);
      return;
    }
    void latest.current(text);
  }, [anonymous, sendAnon, sendDevice, model, scrollAnchor]);

  // THE WAYS PAST A PAUSE. The upgrade opens the plans over the app; a page opens; Continue
  // with credits turns the org's choice on and asks the last question again on
  // the model the reader picked; a switch moves the picker. A refusal of the
  // write (only an org admin may make it) is said under the banner.
  // Credits are money: each way of buying asks first, and says what it will do. Where the org
  // holds credit, buying turns usage credits on and asks the last question again; where it
  // holds none, it turns them on and opens the payment page to add some.
  const again = useSpend(
    "credits",
    t("Turn on usage credits?"),
    t("This turns on usage credits for your organization and asks your last question again."),
    t("Turn on credits"),
  );
  const pay = useSpend(
    "credits",
    t("Buy usage credits?"),
    t("This turns on usage credits for your organization and opens the payment page, where you add credit to it."),
    t("Continue to payment"),
  );
  const [buyWrong, setBuyWrong] = useState("");
  const [buying, setBuying] = useState(false);
  // Only an owner or admin may turn credits on (the limits route answers anyone else 403), so a
  // member is told who can, rather than offered a press that cannot work.
  const member = role(org()) === "member";
  const ASK_ADMIN = t("Only an owner or admin of your organization can buy usage credits. Ask one of them to add credit.");
  /**
   * BUY USAGE CREDITS, the ONE way, wherever it is offered: the banner's Continue with credits,
   * the Need more usage dialog, a refused turn. A refusal is said in the dialog, never swallowed.
   */
  const buyCredits = () => {
    const ready = Boolean(pause?.actions?.some((a) => a.kind === "credits"));
    if (member) {
      setBuyWrong(ASK_ADMIN);
      setNeedMoreUsageOpen(true);
      return;
    }
    (ready ? again : pay).ask(async () => {
      setBuyWrong("");
      // While the request runs the button says so and takes no second press.
      setBuying(true);
      const refused = await setCreditsAfterAllowance(true).then(
        () => "",
        (e: unknown) =>
          (e as { status?: number })?.status === 403 ? ASK_ADMIN : e instanceof Error && e.message ? e.message : t("Credits could not be turned on."),
      );
      setBuying(false);
      if (refused) {
        setBuyWrong(refused);
        setNeedMoreUsageOpen(true);
        return;
      }
      setNeedMoreUsageOpen(false);
      reread();
      if (ready) {
        // A refused question is asked again in its place; one a free model answered is asked once more after that answer.
        const q = [...turns.current].reverse().find((m) => m.role === "user");
        if (q) speak(words(q.content as Said), failures[q.id] ? q.id : undefined);
        return;
      }
      const here = typeof window !== "undefined" ? window.location.href : undefined;
      if (typeof window !== "undefined") outward(payUrl("/amount/card", { org: org(), returnUrl: here }));
    });
  };
  const act = useCallback(
    (a: LimitAction) => {
      if (a.kind === "later") {
        setShut(which);
        // The banner leaves; the reader is put back in the field it stood over.
        document.querySelector('[data-slot="limited-banner"]')?.closest('[data-slot="composer-shell"]')?.querySelector<HTMLElement>('[data-slot="composer-field"]')?.focus();
        return;
      }
      // The upgrade opens the plans here, over the app (./Upgrade.tsx), on the plan the server named.
      if (a.kind === "upgrade") {
        setAsk({ href: a.url });
        return;
      }
      if (a.kind === "switch") {
        if (a.model) mind.pick(a.model);
        return;
      }
      if (a.kind !== "credits") {
        const to = ours(a.url);
        if (to) outward(to);
        return;
      }
      buyCredits();
    },
    // `mind.pick` and `buyCredits` are rebuilt each render; the handler follows them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mind.model, listed, which, buyCredits],
  );

  // A TURN THAT NEVER SPEAKS IS STOPPED. A stream that stays open with nothing
  // in it would leave a Stop button and no answer for as long as the upstream
  // holds the connection; after `STALL` it is ended and its question is said to
  // have gone unanswered, with Try again.
  useEffect(() => {
    if (!chat.streaming) return;
    const clock = window.setTimeout(() => {
      const held = turns.current[turns.current.length - 1];
      if (held && blank(held)) {
        note({ error: null, stalled: true });
        // The stop below ends the turn empty; it is the stall's, so ended() keeps what was said.
        stalling.current = true;
        chat.stop();
      }
    }, STALL);
    return () => window.clearTimeout(clock);
    // Armed once per turn; `chat.stop` is the hook's stable callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.streaming]);

  // A TURN THAT IS SLOW TO SPEAK SAYS SO, long before the stall ends it: the answer's place says
  // it is taking longer than usual and offers Stop, so a silent wait is never a blank.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!chat.streaming) return;
    const clock = window.setTimeout(() => setSlow(true), SLOW);
    return () => window.clearTimeout(clock);
  }, [chat.streaming]);
  /** Stop, from the composer or from a slow turn: the person's stop, never the model's silence. */
  const stopTurn = () => {
    if (tour.live) return tour.stop();
    stopping.current = true;
    stopAnon();
    stopDevice();
    chat.stop();
  };

  // WHICH MODEL ANSWERED each reply, by the reply's turn id, as the gateway named
  // it while the reply streamed (lib/served.ts).
  const [servedBy, setServedBy] = useState<Record<string, Heard>>({});
  useEffect(
    () =>
      onServed((heard) => {
        const answer = [...turns.current].reverse().find((m) => m.role === "assistant");
        if (answer && streaming.current) setServedBy((all) => ({ ...all, [answer.id]: heard }));
      }),
    [],
  );
  const byline = (_id: string) => null;

  // LISTEN reads a part in its speaker's cast voice, through the platform.
  const listen = useCallback(
    (who?: string): Listen =>
      (text, done) =>
        speakAgent(text, { agent: who, token, onEnd: done, onError: done }),
    [token],
  );
  /** The way to open what a part of an answer wrote, where it wrote something. */
  const opener = (text: string) => {
    const a = lead(artifacts(text));
    return a ? () => see(a) : undefined;
  };
  /** Whether what `opener` opens is a page, picture, or interactive A2UI surface: its button is the Preview. */
  const previews = (text: string): boolean => {
    const a = lead(artifacts(text));
    return Boolean(a && (renders(a) || isA2UIBlockName(a.name)));
  };
  const threadActions = useThreadActions();
  // The right-click Delete asks first (thread.tsx `Delete`), as the row menu's does.
  const [deleting, setDeleting] = useState<Thread | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingTurnDraft, setEditingTurnDraft] = useState("");
  useEffect(() => {
    setCustomTitle("");
    setEditingTitle(false);
    setEditingTurnId(null);
    setEditingTurnDraft("");
  }, [open, emptied]);
  const commitEditTurn = useCallback(
    (turnId: string) => {
      const next = editingTurnDraft.trim();
      setEditingTurnId(null);
      setEditingTurnDraft("");
      if (!next) return;
      const list = turns.current;
      const uIdx = list.findIndex((m) => m.id === turnId);
      if (uIdx < 0) return;
      if (anonymous) {
        apply.current((held) => held.slice(0, uIdx));
        if (anonCountRef.current > 0) anonCountRef.current -= 1;
        void sendAnon(next);
        return;
      }
      setFailures((all) => {
        const { [turnId]: _gone, ...rest } = all;
        return rest;
      });
      apply.current((held) => held.slice(0, uIdx));
      setQueued(next);
    },
    [editingTurnDraft, anonymous, sendAnon],
  );
  const redoTurn = useCallback(
    (turnId: string, action?: { mode: "retry" | "think" | "web" | "prompt"; prompt?: string }) => {
      const list = turns.current;
      const aIdx = list.findIndex((m) => m.id === turnId);
      const searchSlice = aIdx >= 0 ? list.slice(0, aIdx) : list;
      let uIdx = -1;
      for (let i = searchSlice.length - 1; i >= 0; i -= 1) {
        if (searchSlice[i]?.role === "user") {
          uIdx = i;
          break;
        }
      }
      const q = uIdx >= 0 ? searchSlice[uIdx] : [...list].reverse().find((m) => m.role === "user");
      if (!q) return;
      const rawQ =
        typeof q.content === "string" ? told(q.content).text : filesOf(q.content).length ? askedOf(q.content as Part[]) : words(q.content as Said);
      if (action?.mode === "think") {
        setChatPrefs({ effort: "max" });
        const next = shared("max");
        if (next) mind.pace(next);
      } else if (action?.mode === "web") {
        setWeb(true);
      }
      const nextPrompt =
        action?.mode === "prompt" && action?.prompt
          ? `${rawQ}\n\n(${action.prompt})`
          : action?.mode === "web"
            ? `${rawQ}\n\n(Search the web for current information.)`
            : rawQ;
      if (anonymous) {
        apply.current((held) => (uIdx >= 0 ? held.slice(0, uIdx) : held));
        if (anonCountRef.current > 0) anonCountRef.current -= 1;
        void sendAnon(nextPrompt, filesOf(q.content));
        return;
      }
      apply.current((held) => (uIdx >= 0 ? held.slice(0, uIdx) : held.filter((m) => m.id !== turnId && m.id !== q.id)));
      setQueued(nextPrompt);
    },
    [anonymous, sendAnon, setChatPrefs, mind],
  );

  // WHAT AN ANSWER MAKES IS KEPT IN THE LIBRARY as it finishes (keep.ts): the
  // answer that just stopped, once the conversation it belongs to has an id.
  const [finished, setFinished] = useState<{ id: string; text: string } | null>(null);
  useKeep(ai, !anonymous && !forgetful, kept ?? open, finished, artifacts);
  // WHAT AN ANSWER MAKES OPENS BESIDE IT. A page or a picture an answer just
  // finished writing is opened as a tab in the side panel.
  const writing = useRef(false);
  useEffect(() => {
    const was = writing.current;
    writing.current = chat.streaming;
    if (!was || chat.streaming) return;
    const done = [...turns.current].reverse().find((m) => m.role === "assistant");
    if (done && typeof done.content === "string" && done.content) setFinished({ id: String(done.id), text: done.content });
    const answer = done;
    const made = typeof answer?.content === "string" ? artifacts(answer.content).filter(renders) : [];
    if (made.length) see(made[made.length - 1]!);
    // On the turn's end only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.streaming]);

  // WHAT WAS SAID, which is not everything the thread holds. The persona rides
  // as a system turn so the wire carries it; drawing it would print a character
  // brief in the transcript as though somebody had typed it, and would make a
  // conversation nobody has spoken in look like one already under way.
  const said = useMemo(
    () => chat.messages.filter((m) => m.role !== "system"),
    [chat.messages],
  );
  // THE PAGE THE CONVERSATION LAST WROTE, for the Preview above the message box
  // on a phone (`PreviewButton`). Read on every turn, streaming included: the
  // Preview is the one place a phone can reach a page, and hiding it while an
  // answer streams is exactly when the person looks for it — after a build,
  // asking "what did you build?" (hanzo-inc/app issue 443). This is safe
  // because `written` only returns a fenced block that is closed, so a
  // half-written fence is not a page, and it reaches back past answers that
  // wrote none to the last page that is finished.
  const page = useMemo(() => lastPage(said), [said]);

  const currentThread = useMemo<Thread>(() => {
    const firstText = said[0]?.content;
    const initialText = typeof firstText === "string" ? firstText : Array.isArray(firstText) ? (firstText[0] as { text?: string })?.text : "";
    const base = mine ?? {
      id: open || "active-chat",
      title: tidy(initialText || t("Untitled")),
      created: Date.now(),
      updated: Date.now(),
      cast: cast.length ? cast : [],
    };
    return customTitle.trim() ? { ...base, title: customTitle.trim() } : base;
  }, [mine, open, said, t, cast, customTitle]);

  const shownTitle = useMemo(() => {
    if (customTitle.trim()) return customTitle.trim();
    if (mine?.title) return tidy(mine.title);
    if (said.length > 0) return tidy(currentThread.title);
    return "";
  }, [customTitle, mine?.title, said.length, currentThread.title]);

  const commitTitle = useCallback(() => {
    const next = titleDraft.trim();
    setEditingTitle(false);
    if (!next || next === shownTitle) return;
    setCustomTitle(next);
    const targetId = mine?.id || kept || open;
    if (targetId && !anonymous && !forgetful) {
      const baseThread = mine ?? { ...currentThread, id: targetId };
      void threadActions.rename(baseThread, next);
    }
  }, [titleDraft, shownTitle, mine, kept, open, anonymous, forgetful, currentThread, threadActions]);

  // A BRANCH IS A NEW SAVED CHAT holding the conversation up to this answer.
  const branchTurn = useCallback(
    (turnId: string) => {
      const kept = branched(turns.current, turnId, plainTurnText, { anonymous, forgetful });
      if (!kept) return;
      // The server names a new thread by its first question, the very title it came from: the branch says it is one.
      ai.threads
        .record(kept)
        .then(async (id) => {
          await ai.threads.update(id, { title: branchName(shownTitle, t) }).catch(() => undefined);
          return id;
        })
        .then(
          (id) => {
            reopen(id);
            toast.success(t("Branched into a new chat"));
          },
          () => toast.error(t("Could not branch this chat")),
        );
    },
    [ai, anonymous, forgetful, reopen, shownTitle, t],
  );

  const currentThreadMap = useMemo(() => {
    const map = new Map(alone);
    if (!map.has(currentThread.id)) map.set(currentThread.id, currentThread);
    return map;
  }, [alone, currentThread]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onContextAction = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        action: string;
        turnId?: string;
      }>).detail;
      if (!detail?.action) return;
      const turn = detail.turnId ? turns.current.find((m) => String(m.id) === detail.turnId) : undefined;
      const turnText = turn
        ? typeof turn.content === "string"
          ? turn.content
          : words(turn.content as Said)
        : "";
      switch (detail.action) {
        case "copy":
          if (turnText) {
            void navigator.clipboard.writeText(turnText).then(
              () => toast.success(t("Copied to clipboard")),
              () => toast.error(t("Could not copy")),
            );
          }
          break;
        case "redo":
          if (detail.turnId) redoTurn(detail.turnId, { mode: "retry" });
          break;
        case "think":
          if (detail.turnId) redoTurn(detail.turnId, { mode: "think" });
          break;
        case "web":
          if (detail.turnId) redoTurn(detail.turnId, { mode: "web" });
          break;
        case "branch":
          if (detail.turnId) branchTurn(detail.turnId);
          break;
        case "listen":
          if (turnText) listen(withWhom ?? undefined)(turnText, () => {});
          break;
        case "open-artifact": {
          const fn = turnText ? opener(turnText) : undefined;
          fn?.();
          break;
        }
        case "rename":
          if (shownTitle) {
            setTitleDraft(shownTitle);
            setEditingTitle(true);
          }
          break;
        case "pin":
          if (!anonymous && !forgetful && (mine || open)) {
            void threadActions.pin(mine ?? currentThread);
          }
          break;
        case "share": {
          const shareBtn = document.querySelector<HTMLElement>('[data-slot="share"]');
          shareBtn?.click();
          break;
        }
        case "schedule":
          if (!anonymous && !forgetful) setPlan(lastAsked());
          break;
        case "archive":
          if (!anonymous && !forgetful && (mine || open)) {
            const targetThread = mine ?? currentThread;
            const wasArchived = Boolean(targetThread.archived);
            void threadActions.archive(targetThread).then((ok) => {
              if (!ok) return;
              if (!wasArchived) {
                const archivedSnapshot: Thread = { ...targetThread, archived: true };
                toast(t("Archived chat"), {
                  duration: 5000,
                  action: {
                    label: t("Undo"),
                    onClick: () => {
                      void threadActions.archive(archivedSnapshot);
                    },
                  },
                });
              } else {
                toast.success(t("Unarchived chat"));
              }
            });
          }
          break;
        case "delete":
          setDeleting(mine ?? currentThread);
          break;
      }
    };
    window.addEventListener("hanzo:chat-context-action", onContextAction);
    return () => window.removeEventListener("hanzo:chat-context-action", onContextAction);
  }, [anonymous, branchTurn, currentThread, forgetful, listen, mine, open, redoTurn, shownTitle, t, threadActions, withWhom]);
  // THE LIKENESS, WHERE ONE WAS DRAWN FOR THIS CHARACTER. `cast.tsx` is the one
  // table of who looks like what, and it says a name it does not hold "is not a
  // problem" — that name wears initials, never another character's face.
  // WHAT THE AGENT CARRIES, THEN WHAT WE CAST. The cast answers for a character
  // it has a part for; an agent named after its job — "Hanzo Researcher" — has
  // no part, so the hero drew nothing while the column beside it drew the
  // record's own picture. Its own answer comes first, which is the order
  // `Face` already states for every other surface.
  const portrait = mate?.avatar ?? persona?.avatar ?? roleOf(withWhom)?.portrait;
  // THE PANEL IS TABS OF PAGES, a browser beside the conversation; what the
  // conversation produced and took in is its Summary (RightPane.tsx), each row
  // opening here. A deck kept from when Artifacts and Sources were tabs lets them go.
  useEffect(() => {
    for (const t of deck.tabs) if (t.kind !== PAGE) deck.shut(t.id);
    // A sweep of what was kept, once the deck is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  /** Whether the field has focus, so the FRAME can wear the ring the field is
   *  no longer allowed to draw. `:focus-within` would say this in CSS; the
   *  stylesheet that would hold it cannot reach past gui's own rule, so the
   *  state is read where the event is. */

  // A free send goes. The data-share choice was made at onboarding, once.
  const guarded = speak;

  /**
   * The draft and the files, sent as one turn.
   *
   * A file goes by REFERENCE: the send waits for each held file's upload to
   * land, then asks the index for the passages that answer the question —
   * across the files put into this turn and every file earlier turns carried —
   * and the turn carries their names and those passages, each citing
   * file › section › ¶n. A file still indexing is waited on for a bounded
   * while; past it the turn says the file is not readable yet rather than
   * answering as though it had been read.
   */
  // WHAT THE PLUGINS THAT ARE ON ADD, asked just before a message goes: words
  // the model reads with it (carried in the turn's own block, as files are), or
  // an answer of the plugin's own, drawn as the reply without asking a model.
  const [prepWrong, setPrepWrong] = useState<string | null>(null);
  // The files a send stopped for, by id; said while any of them is still held and failed, so the
  // sentence goes as soon as the person retries it into the workspace or removes it.
  const [unsent, setUnsent] = useState<string[]>([]);
  const stopped = files.filter((h) => h.state === "failed" && unsent.includes(h.id));
  const unsentSaid =
    stopped.length === 1
      ? t("{file} did not upload, so nothing was sent. Retry or remove it, then send again.", { file: stopped[0].name })
      : stopped.length
        ? t("{files} did not upload, so nothing was sent. Retry or remove them, then send again.", { files: names(stopped, t) })
        : null;
  // A send waiting on its files holds the composer until it has gone or stopped: a second Send
  // in that wait would send twice, or put back the wrong words.
  const delivering = useRef(false);
  const answered = (text: string, reply: string) => {
    apply.current((held) => [
      ...held,
      { id: `u-${Date.now()}`, role: "user", content: text },
      { id: `a-${Date.now()}`, role: "assistant", content: reply },
    ]);
    // A page a plugin's answer carries (a design system's preview) opens beside it at once.
    const made = artifacts(reply).filter(renders);
    if (made.length) see(made[made.length - 1]!);
    if (!anonymous)
      void ai.threads
        .record([{ role: "user", content: text }, { role: "assistant", content: reply }], open ?? undefined)
        .then((id) => (!open && id ? reopen(id) : undefined))
        .catch(() => {});
  };

  // WHAT KAI CHOOSES FOR A MESSAGE (chosen.ts), asked while it is written so it is ready when it
  // goes: one answer a wording, the last few kept. The skills already preloaded are never chosen again.
  const kai = useRef(new Map<string, Promise<Chosen>>());
  const [lastChosen, setLastChosen] = useState<string[]>([]);
  const chosenFor = (text: string, skip: readonly string[], options?: ChooseOptions): Promise<Chosen> => {
    const leave = [...skip, ...carry.gear.gear.skills];
    const key = `${options?.explicit ? "1" : "0"}:${(options?.prefer ?? []).join(",")}:${leave.join(",")}\n${text.trim()}`;
    const kept = kai.current.get(key);
    if (kept) return kept;
    // Only what the `+` shelf offers this person may be chosen for them (chosen.ts `choosable`).
    const p = choose(target, text, leave, skillsCarried(chat.messages), undefined, carry.skills.rows.map((r) => r.id), options);
    kai.current.set(key, p);
    if (kai.current.size > 8) kai.current.delete(kai.current.keys().next().value!);
    return p;
  };
  useEffect(() => {
    if (!choosing || draft.trim().length < 12) return;
    const soon = setTimeout(() => void chosenFor(draft, reviewing(draft) ? ["code-review"] : []), 700);
    return () => clearTimeout(soon);
    // `chosenFor` reads the conversation as it is when the draft rests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, choosing]);

  const submit = (ask: string = draft) => {
    if (tour.live) tour.stop();
    const rawText = ask.trim();
    if (preparing || delivering.current || (!rawText && !files.length)) return;
    setUnsent([]);
    scrollAnchor.onSubmit();
    setWalletRecovery(null);
    const skillCmd = parseSkillCommand(rawText);
    if (skillCmd !== null && !skillCmd.query) {
      setDraft("");
      setPrepWrong(null);
      if (anonymous) {
        answered(rawText, t("Sign in to detect and apply skills with Kai."));
        return;
      }
      void (async () => {
        setPreparing(t("Choosing skills"));
        try {
          const detectQuery = skillContext(chat.messages, lastSubmittedPromptRef.current);
          const picked = await within(
            chosenFor(detectQuery, [], {
              minProbability: EXPLICIT_SURE,
              maxSkills: EXPLICIT_CHOSEN,
              explicit: true,
            }),
            WAIT * 2,
            UNCHOSEN,
          );
          if (picked.names.length) {
            const nextSkills = [...new Set([...carry.gear.gear.skills, ...picked.names])];
            carry.gear.set({ skills: nextSkills });
            setLastChosen(picked.names);
            answered(rawText, `Applied skills via Kai: ${picked.names.map((n) => `**${n}**`).join(", ")}.`);
          } else {
            answered(rawText, t("No matching skills detected for this conversation yet. Try `/skill <topic>` or describe what you are working on."));
          }
        } catch (e) {
          setPrepWrong(e instanceof Error ? e.message : String(e));
        } finally {
          setPreparing(null);
        }
      })();
      return;
    }
    const skillAsk = skillCmd?.query || null;
    const text = skillAsk ?? rawText;
    const wantChoose = choosing || (!anonymous && Boolean(skillAsk));
    if (text) lastSubmittedPromptRef.current = text;
    const isPrOrReview = reviewing(text);
    // A build nobody described gets an ask-first note, not the build note:
    // the build note would tell the model to build a Hanzo showcase at once
    // (issue 442). `buildNote` keeps the old note for a described build, and
    // asks once: after any answer in this conversation it builds.
    const demoNote = buildNote(text, chat.messages.some((m) => m.role === "assistant"));
    // A review brings the review skill to THAT message while Hanzo chooses; it is no longer
    // preloaded into the chat for every message after. Preloading, only the person's picks join.
    const ponyNote = [
      isPrOrReview && chatPrefs.bring !== "preload"
        ? 'Use the skill "code-review" (Ponytail Thermo-Nuclear Code Review + Code Judo): perform a rigorous multi-pass PR/diff review checking correctness, edge cases, race conditions, security, and maintainability.'
        : "",
      demoNote,
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!wantChoose && !carry.preparing) return deliver(text, ponyNote);
    setDraft("");
    setPrepWrong(null);
    void (async () => {
      // Kai's answer is usually in hand: the status shows only while it is still awaited.
      const slow = carry.preparing ? null : setTimeout(() => setPreparing(t("Choosing skills")), 200);
      if (carry.preparing) setPreparing(t("Preparing"));
      try {
        const authoringSkill = Boolean(skillAsk && isSkillAuthoring(skillAsk));
        const chooseOpts: ChooseOptions | undefined = skillAsk
          ? {
              minProbability: EXPLICIT_SURE,
              maxSkills: EXPLICIT_CHOSEN,
              explicit: true,
              ...(authoringSkill ? { prefer: ["skill-creator"] } : {}),
            }
          : undefined;
        const waitMs = skillAsk ? WAIT * 2 : WAIT;
        const picked = wantChoose && text ? await within(chosenFor(text, isPrOrReview ? ["code-review"] : [], chooseOpts), waitMs, UNCHOSEN) : UNCHOSEN;
        if (slow) clearTimeout(slow);
        if (wantChoose) setLastChosen([...(isPrOrReview ? ["code-review"] : []), ...picked.names]);
        if (skillAsk && !authoringSkill && picked.names.length) {
          const nextSkills = [...new Set([...carry.gear.gear.skills, ...picked.names])];
          carry.gear.set({ skills: nextSkills });
        }
        const skillNote = skillAsk ? skillCommandNote(skillAsk, picked.names, authoringSkill) : "";
        const notes = [picked.text, skillNote, ponyNote].filter(Boolean).join("\n\n");
        if (!carry.preparing) return deliver(text, notes);
        // The files held for this message, as bytes, for a plugin that reads them (PDF).
        const bytes = await Promise.all(
          files.filter((h) => h.href).map(async (h) => new File([await (await fetch(h.href)).blob()], h.name, { type: h.type })),
        );
        const got = await carry.prep({ text, files: bytes, thread: open ?? "" }, new AbortController().signal);
        // An answer of a plugin's own (a deck) is the answer, whatever else was prepared.
        if (got.reply) return answered(text, got.reply);
        deliver(text, [got.system, notes].filter(Boolean).join("\n\n"));
      } catch (e) {
        setPrepWrong(e instanceof Error ? e.message : String(e));
        setDraft(text);
      } finally {
        if (slow) clearTimeout(slow);
        setPreparing(null);
      }
    })();
  };

  /** Dispatch a Google A2UI 1.0 interactive surface action as the user's next turn. */
  const handleA2UIAction = (event: A2UIActionEvent) => {
    if (chat.streaming || anonBusy || deviceBusy || preparing) return;
    const message = formatA2UIActionMessage(event).trim();
    if (!message) return;
    submit(message);
  };

  const deliver = (text: string, extra: string) => {
    const holding = files.slice();
    /*
      A FILE THAT FAILS WHILE IT IS SENT NEVER GOES WITHOUT A WORD. Nothing is sent, the words
      and the files stay on the composer, and it says which and what to do. One that had already
      failed, its reason under it, is left behind as the person chose by sending; one removed
      while the send waited is gone by their hand. `got` is what each held file came to.
    */
    const stopsFor = (got: readonly unknown[]): boolean => {
      const still = new Set(paneOf(at).held.map((h) => h.id));
      const lost = holding.filter((h, i) => !got[i] && h.state !== "failed" && still.has(h.id));
      if (!lost.length) return false;
      setDraft((now) => now || text);
      setUnsent(lost.map((h) => h.id));
      return true;
    };
    // Signed out, files are only held on a host with its own engine (pane.ts `hold`): they are read here and go to it as parts.
    if (anonymous && holding.length) {
      delivering.current = true;
      void (async () => {
        let read: Awaited<ReturnType<typeof readLocal>>[];
        try {
          read = await Promise.all(holding.map(readLocal));
        } finally {
          delivering.current = false;
        }
        if (stopsFor(read)) return;
        const attached = holding.flatMap((h, i) => {
          const got = read[i];
          return got ? [partOf({ id: h.id, name: h.name, type: h.type, size: h.size }, got)] : [];
        });
        if (!attached.length && !text) return;
        setDraft("");
        spend(at);
        guarded(text || `What is in ${names(holding)}?`, undefined, attached);
      })();
      return;
    }
    const earlier = carriedIn(chat.messages);
    if (!holding.length && !earlier.length) {
      setDraft("");
      guarded(extra ? carrying(text, extra) : text);
      return;
    }
    setDraft("");
    delivering.current = true;
    void (async () => {
      try {
        if (holding.some((h) => !h.file)) setPreparing(t("Uploading {files}", { files: names(holding, t) }));
        const arrived = await Promise.all(holding.map(landed));
        delivering.current = false;
        if (stopsFor(arrived)) return;
        const landedFiles = arrived.filter((f): f is WorkFile => !!f);
        spend(at);
        const attached = landedFiles.map(refOf);
        const reused = earlier.filter((f) => !attached.some((a) => a.id === f.id));
        const all = [...attached, ...reused];
        if (!all.length) {
          if (text) guarded(extra ? carrying(text, extra) : text);
          else setDraft(text);
          return;
        }
        setPreparing(t("Reading {files}", { files: names(all, t) }));
        const now = await readable(ai, landedFiles, READ_WAIT);
        let grounds = null;
        let why: string | undefined;
        try {
          grounds = await retrieve(ai, text || `What is in ${names(all)}?`, all.map((f) => f.id), 8);
        } catch {
          why = "the workspace could not be read just now";
        }
        if (!grounds?.passages.length) why = why ?? unread(now);
        guarded(compose(text, { attached, reused }, grounds, why, partly(now), extra));
      } finally {
        delivering.current = false;
        setPreparing(null);
      }
    })();
  };

  /*
    WHAT AN UNANSWERED QUESTION LOOKS LIKE: a turn of its own directly under it,
    naming who was asked, saying what went wrong in the reader's words, and
    offering Try again. Every question ends in an answer or in one of these,
    never in nothing: the thread drawn is `shown`, which puts one after every
    question with no answer after it.

    The refusals the reader can act on keep the server's sentence and its way
    out — Add credit only for the caller's OWN wallet (`insufficient_balance`),
    Upgrade for a plan limit, Sign in for a visitor. A model provider that did
    not answer (`providers_exhausted`, or any 5xx on the turn) is ours, and says
    so plainly with Try again; the upstream account named inside it is not the
    reader's to fund.
  */
  const shown = useMemo(() => {
    const out: ChatMessage[] = [];
    const held = said.filter((one, i) => !blank(one) || ((chat.streaming || deviceBusy) && i === said.length - 1));
    held.forEach((one, i) => {
      out.push(one);
      if (one.role !== "user") return;
      const next = held[i + 1];
      if (!next || next.role === "user") out.push({ id: `${FAILED}:${one.id}`, role: "assistant", content: "" });
    });
    // A question on its way out has no answer yet and no failure either.
    if ((queued !== null || deviceBusy) && out.length && String(out[out.length - 1].id).startsWith(`${FAILED}:`)) out.pop();
    return out;
  }, [said, chat.streaming, deviceBusy, queued]);

  const failure = (question: ChatMessage) => {
    const failed = failures[question.id];
    const text = words(question.content as Said);
    const whom = addressed(text, cast);
    const wrong = failed?.error ?? null;
    const how = wrong ? refusalOf(wrong) : null;
    // A BILLING REFUSAL is said in the gateway's words; its way past —
    // Upgrade, Add prepaid credit — is the banner over the composer. Usage spent
    // until a reset answers the same until then, so it offers no Try again.
    const bill = wrong ? billed(wrong) : null;
    const resign = !bill && !!wrong && (refused(wrong) || /audience not allowed|invalid access token/i.test(wrong.message));
    const lift = free && !bill ? planRequired(wrong) : null;
    // AN EMPTY WALLET is cleared by money alone: asking again meets the same refusal, so it
    // offers no Try again, only Buy usage credits.
    const broke = Boolean(how?.wallet);
    const reason = why(failed);
    const said = reason === "gone"
      ? t("No answer came back for this question.")
      : reason === "stopped"
        ? t(STOPPED)
        : reason === "stalled"
        ? t("{model} sent nothing for {minutes} minutes, so the turn was stopped.", { model: nameOf(model, listed), minutes: STALL / 60_000 })
        : reason === "empty"
          ? t("{model} answered with nothing.", { model: nameOf(model, listed) })
          : broke
            ? t("Your balance is empty.")
          : bill
            ? spent?.message ?? (spends(bill.code) ? (uncapped(limits) ? t("Your balance is empty.") : t("Usage reached.")) : bill.message || plainly(wrong, t("this conversation"), t))
            : resign
            ? t(anonymous
              ? "Sign in to ask this."
              : "Your session needs to be refreshed. Sign in to reconnect.")
            : how?.provider
              ? t("{model} is unavailable right now.", { model: familyOf(model) || nameOf(model, listed) })
              : plainly(wrong, t("this conversation"), t);
    return (
      <Failure retryLabel={t("Try again")} onRetry={resign || lift || broke || spends(bill?.code ?? "") ? undefined : () => speak(text, question.id)}>
        <YStack gap="$2">
          <Text fontSize="$3" color="$ink">
            {whom.length ? `${t("No answer from {names}.", { names: join(whom, t) })} ` : ""}
            {said}
          </Text>
          {how?.provider && wrong ? <Why text={detail(wrong)} /> : null}
          {lift || broke || (!bill && (resign || how?.visitor)) ? (
            <XStack gap="$2" flexWrap="wrap">
              {resign ? (
                <Button
                  size="sm"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      localStorage.removeItem("hanzo_iam_access_token");
                      localStorage.removeItem("hanzo_iam_refresh_token");
                    }
                    if (anonymous) signInWithDraft(LOGIN);
                    else enter(LOGIN);
                  }}
                >
                  {t("Sign in")}
                </Button>
              ) : lift ? (
                <Button size="sm" variant="outline" onClick={() => setAsk({ ...lift, model: nameOf(model, listed) })}>
                  {t("Upgrade")}
                </Button>
              ) : how?.visitor ? (
                <Button size="sm" variant="outline" onClick={() => (anonymous ? signInWithDraft(LOGIN) : enter())}>
                  {t("Sign in to keep going")}
                </Button>
              ) : member ? (
                <Text data-slot="ask-admin" fontSize="$2" color="$soft">
                  {ASK_ADMIN}
                </Text>
              ) : (
                <Button size="sm" $max-sm={{ minH: 44 }} disabled={buying} onPress={buyCredits}>
                  {t("Buy usage credits")}
                </Button>
              )}
            </XStack>
          ) : null}
        </YStack>
      </Failure>
    );
  };

  // Dev, from the Summary's Create file or site: a move inside the app where the
  // host's app reads the path (hanzo.ai), else Dev on hanzo.ai, as the shell's
  // Dev place goes from a host without it (hanzo.team).
  const pathed = useHost().path !== null;
  const create = () => (pathed ? go(app("")) : outward(dev()));
  const sections = useSections({
    at,
    said,
    held: files,
    deck,
    onCreate: create,
    onInspectA2UI: inspectA2UI,
    savedComponents: savedA2UI,
  });

  const panelKinds = useMemo<readonly Kind[]>(
    () => [
      {
        id: A2UI_KIND,
        label: activeA2UI?.title || t("Interactive UI"),
        icon: <Sparkles size={14} aria-hidden />,
        render: () => (
          <A2UIPreviewPane
            active={activeA2UI}
            saved={savedA2UI}
            onAction={handleA2UIAction}
            onSelectSaved={(item) =>
              inspectA2UI({ payload: item.payload, title: item.name, savedId: item.id })
            }
            onSave={(info) => saveA2UI(info)}
            onRename={(id, name) => {
              const updated = renameA2UIComponent(id, name);
              if (updated) {
                setActiveA2UI((cur) => (cur?.savedId === id ? { ...cur, title: updated.name } : cur));
              }
            }}
            onDelete={(id) => {
              deleteA2UIComponent(id);
              setActiveA2UI((cur) => (cur?.savedId === id ? { ...cur, savedId: undefined } : cur));
            }}
            onChangePayload={(payload) => {
              setActiveA2UI((cur) => (cur ? { ...cur, payload } : cur));
            }}
          />
        ),
      },
    ],
    // handleA2UIAction reads current closure; activeA2UI & savedA2UI drive the tab UI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeA2UI, savedA2UI, inspectA2UI, saveA2UI, t],
  );

  /** The tabs' browser, as this conversation offers it: the org's sites to start from, and a page asked about, captured or opened in Dev. */
  const browsing = {
    suggested: sites,
    onAsk: (page: { url: string; title: string; selection?: string }) => {
      const quote = page.selection ? `\n> ${page.selection.trim().split("\n").join("\n> ")}` : "";
      setDraft((was) => `${was ? `${was}\n\n` : ""}${t("About {title} ({url}):", { title: page.title, url: page.url })}${quote}\n`);
    },
    onCapture: (file: File) => void hold(at, [file], via),
    onDev: (page: { url: string }) => {
      const slug = new URL(page.url).hostname.match(/^([a-z0-9-]+)\.hanzo\.app$/)?.[1] ?? null;
      outward(dev(slug));
    },
  };

  // THE COMPOSER'S SLOTS (@hanzo/ui/chat): this pane hands it what it carries,
  // and the composer draws the rest the way the person's setting says.
  // What pressing a suggestion does, at once: open what it names, send its prompt
  // here (the pane is a new chat while one shows), hand its run to Dev, or make
  // its scheduled task and show it in Scheduled tasks.
  // A suggestion's scheduled task spends by itself from then on: it asks first, through the app's one question.
  const scheduling = useBuildSpend();
  const hint = (a: Act, row?: Hint) => {
    handleHint(a, row, { reopen, submit, target, setPrepWrong, t, confirm: scheduling.confirm });
  };
  // A chat a suggestion in Dev left for this pane is sent once the pane is a new
  // chat: the address's own conversation let go of, nothing said yet.
  const [handed] = useState(() => ({ prompt: anonymous ? "" : taken("send") }));
  useEffect(() => {
    if (!handed.prompt || open || said.length) return;
    const p = handed.prompt;
    handed.prompt = "";
    submit(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, said.length]);

  const autoAsked = useRef("");
  useEffect(() => {
    const q = (initial || "").trim();
    if (!q || !settled || autoAsked.current === q || open) return;
    autoAsked.current = q;
    setDraft("");
    if (anonymous) {
      void sendAnon(q);
    } else {
      setQueued(q);
    }
  }, [initial, open, anonymous, settled, sendAnon]);

  const families = useFamilies(mind, (id) => setAsk({ model: nameOf(id, listed) } as Ask));
  const showAccessMode =
    devMode || carry.on.length > 0 || cast.length > 0 || chatPrefs.approvalMode === "manual";
  // ON A PHONE THE PREVIEW IS NAMED where the message box is. The panel is a
  // sheet there, shut until something opens it; the header that holds its
  // toggle on a laptop is not drawn, and an answer's own Preview scrolls away
  // with it. So while the sheet is shut, the page the conversation last wrote
  // stands one labelled press away (hanzo-inc/app issue 443).
  const previewing = !wide && !panel ? page : null;
  const isBusy = chat.streaming || anonBusy || deviceBusy;

  const quoteIntoComposer = useCallback(
    (source: string) => {
      const quoted = formatQuote(source);
      if (!quoted) return;
      setDraft((was) => (was.trim() ? `${was.trimEnd()}\n\n${quoted}` : quoted));
      if (typeof document !== "undefined") {
        queueMicrotask(() => {
          document.querySelector<HTMLElement>('[data-slot="composer-field"]')?.focus();
        });
      }
    },
    [setDraft],
  );

  const shareBlockSnippet = useCallback(
    (source: string) => {
      const url = open && typeof window !== "undefined" ? window.location.href : undefined;
      const snippet = buildShareSnippet(source, { title: shownTitle || undefined, url });
      if (!snippet) return;
      void navigator.clipboard?.writeText(snippet).then(
        () => toast.success(t("Copied shareable snippet")),
        () => toast.error(t("Could not copy")),
      );
    },
    [open, shownTitle, t],
  );

  const shareMessage = useCallback(
    (source: string) => {
      if (open && !anonymous && !forgetful) {
        setShareDialogOpen(true);
        return;
      }
      shareBlockSnippet(source);
    },
    [anonymous, forgetful, open, shareBlockSnippet],
  );

  const composer: ComposerProps = {
      value: draft,
      onChange: (next) => {
        if (tour.live) tour.stop();
        setDraft(next);
      },
      onSend: () => submit(),
      onStop: stopTurn,
      busy: isBusy,
      ...({ "data-busy": isBusy ? "true" : undefined } as object),
      // The composer's own lift over the keyboard is for a page that does not follow the
      // viewport; inside a window that does, a second lift floats it a keyboard above the keyboard.
      ...(fitted ? { mb: 0 } : null),
      // Files alone are a message: what is held goes with an empty draft too.
      ready: Boolean(draft.trim() || files.length),
      // `label` keeps the accessible name constant; the placeholder matches the desktop workspace prompt.
      label: t("Ask anything"),
      placeholder: t("Work with {brand}", { brand: brand() }),
      // At the thread's measure.
      column: true,
      // Private: the frame drops its ground and dashes its edge (@hanzo/ui ≥ 8.29.40); the
      // toggled ghost in the head and this frame are the whole of what says it.
      forgetful,
      children: hosted ? (
        filteredListed.length ? (
          <XStack flex={1} minW={0} items="center" justify="flex-end" data-slot="host-model">
            <Tune mind={{ ...mind, model, models: filteredListed }} />
          </XStack>
        ) : undefined
      ) : anonymous ? undefined : (
        <XStack
          flex={1}
          minW={0}
          items="center"
          justify="space-between"
          gap="$1.5"
          flexWrap="wrap"
          $sm={{ flexWrap: "nowrap" }}
        >
          <XStack items="center" gap="$0.5" minW={0} shrink={1} flexWrap="wrap">
            {/* How skills, agents and personas join a message: Hanzo chooses, or only what was preloaded (issue 314). */}
            <Bring value={chatPrefs.bring} onChange={(bring) => setChatPrefs({ bring })} last={lastChosen} />
            {showAccessMode ? (
              <>
                <XStack
                  render="button"
                  data-slot="composer-access-mode"
                  data-mode={chatPrefs.approvalMode === "manual" ? "manual" : "auto"}
                  aria-label={chatPrefs.approvalMode === "manual" ? t("Ask first") : t("Auto-run")}
                  items="center"
                  gap="$1"
                  height={28}
                  px="$1.5"
                  rounded="$3"
                  cursor="pointer"
                  borderWidth={1}
                  borderColor="transparent"
                  transition="quickest"
                  hoverStyle={{ bg: "$hover", borderColor: "var(--border-strong)" }}
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                  $max-sm={{ minH: 44 }}
                  onClick={() => {
                    const next = chatPrefs.approvalMode === "manual" ? "auto" : "manual";
                    setChatPrefs({ approvalMode: next });
                    carry.mode.set(next);
                  }}
                >
                  <ShieldCheck
                    size={13.5}
                    strokeWidth={1.8}
                    color="var(--text-secondary)"
                    aria-hidden
                  />
                  <Text
                    fontSize="$1"
                    lineHeight={16}
                    fontWeight="500"
                    color="$aside"
                    numberOfLines={1}
                  >
                    {chatPrefs.approvalMode === "manual" ? t("Ask first") : t("Auto-run")}
                  </Text>
                </XStack>
                <InfoHint
                  text={t("Controls whether Hanzo runs tools automatically or asks before each step.")}
                  size={13}
                />
              </>
            ) : null}
          </XStack>
          <XStack items="center" gap="$1" shrink={0} minW={0}>
            <Tune
              mind={{ ...mind, models: filteredListed }}
              effort={{
                value: chatPrefs.effort || "auto",
                set: (eff) => {
                  setChatPrefs({ effort: eff as typeof chatPrefs.effort });
                  const next = shared(eff as typeof chatPrefs.effort);
                  if (next) mind.pace(next);
                },
                items: EFFORTS,
              }}
              mode={null}
              limits={limits}
              onUpgrade={(id) => setAsk({ model: nameOf(id, listed) } as Ask)}
            />
          </XStack>
        </XStack>
      ),
      // A file or an image pasted into the field is held like a picked one.
      field: {
        width: "100%",
        minW: 0,
        onPaste: (e: React.ClipboardEvent) => {
          if (!e.clipboardData?.files?.length) return;
          e.preventDefault();
          void hold(at, Array.from(e.clipboardData.files), via);
        },
      },
      // WHAT GOES WITH THE MESSAGE, above the frame and at its width: the
      // pause and its ways past, wallet recovery, one chip a file, and talk mode's words.
      head:
        previewing || files.length || turnedAway || prepWrong || unsentSaid || preparing || talk.open || talk.refusal || banner || simulatedResetAt || walletRecovery ? (
          <>
            {previewing ? <PreviewButton name={previewing.name} onOpen={() => see(previewing)} /> : null}
            {walletRecovery ? (
              <XStack
                role="alert"
                data-slot="wallet-recovery-strip"
                items="center"
                justify="space-between"
                gap="$2.5"
                flexWrap="wrap"
                px="$3"
                py="$2"
                rounded="$4"
                bg="var(--surface-card)"
                borderWidth={1}
                borderColor="var(--border-strong)"
              >
                <YStack gap="$0.5" flex={1} minW={180}>
                  <Text fontSize="$2" fontWeight="600" color="$ink">
                    {t("Out of credits — your prompt was kept in the composer")}
                  </Text>
                  <Text fontSize="$1" color="$soft">
                    {t("Switch to another model to keep going now.")}
                  </Text>
                </YStack>
                <XStack items="center" gap="$1.5" flexWrap="wrap">
                  <Button
                    size="xs"
                    variant="outline"
                    rounded={999}
                    borderColor="var(--border-strong)"
                    $max-sm={{ minH: 44 }}
                    onPress={switchModelFromRecovery}
                  >
                    {t("Switch model")}
                  </Button>
                  <Box
                    render={<button type="button" title={t("Dismiss")} />}
                    aria-label={t("Dismiss")}
                    onClick={() => setWalletRecovery(null)}
                    display="flex"
                    items="center"
                    justify="center"
                    width={28}
                    height={28}
                    rounded={999}
                    cursor="pointer"
                    hoverStyle={{ bg: "$hover" }}
                    focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                    $max-sm={{ minW: 44, minH: 44 }}
                  >
                    <X size={14} color="var(--muted-foreground)" aria-hidden />
                  </Box>
                </XStack>
              </XStack>
            ) : null}
            {/* TURNED AWAY: what is used and until when, the ways past it, and
                the usage page — the shell's Settings pane, or the builder's
                Usage (dev.tsx answers the request there). */}
            {(banner && isUsageLimitReached) || simulatedResetAt ? (
              <NeedMoreUsageBanner
                resetsAt={pause?.resets_at ?? simulatedResetAt}
                fallbackModel={pause?.fallback ? nameOf(pause.fallback, listed) : null}
                isUncapped={uncapped(limits)}
                customMessage={banner?.message ?? null}
                onGetMoreUsage={() => setNeedMoreUsageOpen(true)}
                onSeeUsage={() => showSettings("usage")}
              />
            ) : banner ? (
              <LimitedBanner
                message={banner.message}
                actions={banner.actions}
                onAction={act}
                onUsage={() => showSettings("usage")}
                labels={{ usage: t("See usage"), dismiss: t("Dismiss") }}
              />
            ) : null}
            {files.length ? (
              <XStack gap="$1.5" flexWrap="wrap" role="list" aria-label={t("Attached files")} data-slot="composer-attached">
                {files.map((one) => (
                  <HeldChip
                    key={one.id}
                    one={one}
                    onOpen={openFile}
                    onRemove={() => drop(at, one.id)}
                    onRetry={one.state === "failed" && retryable(one.id) ? () => (setUnsent((was) => was.filter((id) => id !== one.id)), void retry(at, one.id, via)) : undefined}
                    onSave={anonymous ? undefined : (url, id) => keepOne(url, id, one.name, one.type)}
                  />
                ))}
              </XStack>
            ) : null}
            {preparing ? (
              <Text role="status" aria-live="polite" data-slot="composer-preparing" fontSize="$2" color="$soft">
                {preparing}…
              </Text>
            ) : null}
            {turnedAway || prepWrong || unsentSaid ? (
              <Text role="alert" fontSize="$2" color={BAD}>
                {turnedAway || prepWrong || unsentSaid}
              </Text>
            ) : null}
            {/* TALK MODE'S OWN TURNS: what Hanzo is saying, or why it cannot. */}
            {talk.open || talk.refusal ? (
              <Text
                role="status"
                aria-live="polite"
                data-slot="composer-talk-reply"
                fontSize="$2"
                color={talk.refusal ? BAD : "$soft"}
              >
                {talk.refusal
                  ? worded(talk.refusal)
                  : talk.reply
                    ? `Hanzo: ${talk.reply}`
                    : t(talk.state === "listening"
                      ? "Listening — speak, and Hanzo answers aloud."
                      : "Connecting…")}
              </Text>
            ) : null}
          </>
        ) : undefined,
      // THE `+`: files (the Sources tab's "Attach files", one press closer),
      // who is in the conversation, the skills, and the two switches.
      plus: (() => {
        const commonPlus = {
          upload: () => take(at, via),
          // A visitor has no Library: their files come from this computer.
          library: () => (anonymous ? take(at, via) : setPicking(true)),
          createImage: () => {
            setDraft((prev) => (prev.trim() ? prev : t("Create an image of ")));
          },
          browserTabs: () => {
            if (!deck.tabs.length) {
              deck.open({ kind: PAGE, title: t("New tab"), url: "" });
            }
            setPanel(true);
          },
          webSearch: searches ? () => setWeb(true) : undefined,
          thinking: {
            on: chatPrefs.effort === "max",
            set: (on: boolean) => {
              const eff = on ? "max" : "auto";
              setChatPrefs({ effort: eff });
              const next = shared(eff);
              if (next) mind.pace(next);
            },
          },
          research: { on: carry.gear.gear.research, set: (on: boolean) => carry.gear.set({ research: on }) },
        };
        return anonymous
          ? {
              ...commonPlus,
              skills: carry.skills,
              plugins: carry.plugins,
            }
          : {
              ...commonPlus,
              agents: agentShelf,
              skills: carry.skills,
              design: carry.design,
              plugins: carry.plugins,
              memory: { on: carry.gear.gear.memory, set: (on: boolean) => carry.gear.set({ memory: on }) },
            };
      })(),
      // Who is in the conversation, then what it carries, as chips after `+`.
      carried: [
        ...cast.map((name) => ({
          id: `agent:${name}`,
          label: name,
          icon: <Face src={faces[name]?.avatar} emoji={faces[name]?.emoji} name={name} size={16} />,
          onRemove: () => seat(cast.filter((one) => one !== name)),
        })),
        ...(web && searches ? [{ id: "web", label: t("Web search"), icon: <Globe size={14} aria-hidden />, onRemove: () => setWeb(false) }] : []),
        ...carry.on,
      ],
      slash: carry.skills,
      at: carry.plugins,
      status: null,
      mode: null,
      mind: null,
      effort: undefined,
      chips: anonymous ? undefined : families,
      defaults: { chips: false, mode: false, model: false },
      limits,
      onUpgrade: (id) => setAsk({ model: nameOf(id, listed) } as Ask),
      voice,
      language: chatPrefs.showLanguage ? spoken : null,
      onLanguage: speakIn,
      talk,
      // While nothing has been said: what is worth doing next.
      starters:
        said.length === 0 && !anonymous && !forgetful ? (
          <YStack gap="$1.5">
            <Suggestions rows={hints.rows} onAct={hint} onDismiss={hints.dismiss} state={hints.state} onTurn={hints.turn} />
            {hints.state === "on" && hints.rows.length > 0 ? <Suggested /> : null}
          </YStack>
        ) : undefined,
  };

  return (
    // A COLUMN: the head row, then the talk taking the rest (`data-slot="talk"`).
    // Not a grid of `auto` and `1fr` rows: on a phone the head is display none,
    // which leaves the grid, so the talk landed in the `auto` row and stood its
    // content's height at the top of the pane.
    <YStack
      width="100%"
      height="100%"
      minH={0}
      position="relative"
      data-slot="conversation"
      // A LINK IN AN ANSWER OPENS IN A TAB beside the conversation when the tab
      // can show it — a site or preview we host — and in a browser tab of its
      // own otherwise, as a modified click always does.
      onClickCapture={(press: unknown) => {
        const e = press as React.MouseEvent<HTMLElement>;
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
        if (!a || !/^https?:/.test(a.href) || !frames(a.href)) return;
        e.preventDefault();
        deck.open({ kind: PAGE, title: tabName(a.href), url: a.href });
        setPanel(true);
      }}
      // Entered and left once for every child crossed, so the veil follows a
      // count rather than the last event.
      onDragEnter={(e: React.DragEvent) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e: React.DragEvent) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(e: React.DragEvent) => {
        depth.current = 0;
        setDragging(false);
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        // A dropped folder arrives as entries; each file under it goes up with its path.
        void dropped(e.dataTransfer).then((list) => hold(at, list, via));
      }}
    >
      <Schedule
        open={plan !== null}
        onOpenChange={(open) => {
          if (!open) setPlan(null);
        }}
        prompt={plan ?? ""}
        model={model}
        models={models.map((m) => ({ id: m.id, name: nameOf(m.id, listed) }))}
      />
      {dragging ? (
        <YStack
          data-slot="drop-veil"
          aria-hidden
          position="absolute"
          t={0}
          r={0}
          b={0}
          l={0}
          z={20}
          p="$4"
          items="center"
          justify="center"
          bg="var(--background)"
          opacity={0.94}
          pointerEvents="none"
        >
          <YStack
            items="center"
            justify="center"
            gap="$2"
            px="$6"
            py="$5"
            maxW={420}
            width="100%"
            bg="var(--popover)"
            borderWidth={2}
            borderStyle="dashed"
            borderColor="var(--border-strong)"
            rounded="$5"
          >
            <XStack
              width={44}
              height={44}
              rounded={999}
              bg="$panel"
              borderWidth={1}
              borderColor="var(--border)"
              items="center"
              justify="center"
            >
              <Upload size={18} color="var(--foreground)" aria-hidden />
            </XStack>
            <Text fontSize="$4" fontWeight="600" color="$ink" text="center">
              {t("Drop files, images, or PDFs to attach")}
            </Text>
            <Text fontSize="$2" color="$soft" text="center">
              {t("Release anywhere in this chat to include them with your next message.")}
            </Text>
          </YStack>
        </YStack>
      ) : null}
      <XStack
        data-slot="conversation-head"
        group
        // On the rail's line from a tablet up; a phone's own bar is BAND.
        height={BAND}
        $md={{ height: inPane(HEAD) }}
        $touchable={{ height: inPane(TOUCH_HEAD) }}
        display="grid"
        gridTemplateColumns="minmax(0, 1fr) auto"
        items="center"
        gap="$3"
        paddingInlineStart={INSET - 8}
        // The last mark's centre INSET from the pane's end edge, as the rail's first is from the
        // window's start: half the 32px mark.
        paddingInlineEnd={INSET - 16}
        shrink={0}
        data-tauri-drag-region="deep"
        onMouseDown={dragWindow}
        onDoubleClick={toggleWindowMaximize}
        $max-md={!mine && !cast.length && !said.length && !deck.tabs.length ? { display: 'none' } : undefined}
      >
        <XStack items="center" gap="$2" minW={0} data-tauri-drag-region="">
          {editingTitle && shownTitle && (sidebarClosed || !media.md) ? (
            <Input
              data-slot="conversation-title-input"
              data-tauri-drag-region="false"
              data-no-drag="true"
              aria-label={t("Chat title")}
              value={titleDraft}
              autoFocus
              maxLength={200}
              size="sm"
              flex={1}
              minW={120}
              maxW={360}
              onChangeText={setTitleDraft}
              onBlur={commitTitle}
              onKeyDown={(e: { key?: string; preventDefault?: () => void; stopPropagation?: () => void }) => {
                e.stopPropagation?.();
                if (e.key === "Enter") {
                  e.preventDefault?.();
                  commitTitle();
                } else if (e.key === "Escape") {
                  e.preventDefault?.();
                  setEditingTitle(false);
                }
              }}
            />
          ) : shownTitle && (sidebarClosed || !media.md) ? (
            <XStack
              render="button"
              data-slot="conversation-title"
              data-tauri-drag-region="false"
              data-no-drag="true"
              aria-label={shownTitle}
              items="center"
              gap="$1.5"
              px="$2"
              py="$1"
              rounded="$3"
              minW={0}
              shrink={1}
              cursor="pointer"
              hoverStyle={{ bg: "$hover" }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
              $max-sm={{ minH: 44 }}
              onClick={() => {
                setTitleDraft(shownTitle);
                setEditingTitle(true);
              }}
            >
              <Text fontSize={15} lineHeight={20} fontWeight="500" color="$ink" numberOfLines={1} shrink={1} minW={0}>
                {shownTitle}
              </Text>
            </XStack>
          ) : null}
          {/* WHO IS AT THE OTHER END, or nothing at all.
              `withWhom || "Jobs"` put a name and a photograph on a conversation the
              reader had chosen nobody for — the same defect the empty state
              below already fixed once, still standing up here. The badge beside
              it read "VIP · AI" for everyone, which is not a fact about any
              agent: no row carries a tier, so there is nothing to draw. */}
          {cast.length ? (
            // EVERYONE IN THE CONVERSATION, each with the control that lets
            // them out. The strip under the composer adds and removes the same
            // people; either place changes the one cast. The row scrolls
            // sideways on a narrow screen rather than pushing the header's
            // controls off it, and a phone shows faces without names.
            <XStack
              role="list"
              aria-label={t("Agents in this chat")}
              data-tauri-drag-region="false"
              data-no-drag="true"
              items="center"
              gap="$1.5"
              minW={0}
              overflowX="auto"
              // The row scrolls without drawing a bar; gui types no `scrollbarWidth`.
              $platform-web={{ scrollbarWidth: "none" }}
            >
              {cast.map((name) => (
                <XStack
                  key={name}
                  role="listitem"
                  items="center"
                  gap="$1.5"
                  paddingInlineStart="$1"
                  paddingInlineEnd="$0.5"
                  py="$0.5"
                  rounded={999}
                  borderWidth={1}
                  borderColor="$borderColor"
                  shrink={0}
                >
                  <Face
                    src={faces[name]?.avatar ?? (name === withWhom ? portrait : undefined)}
                    emoji={faces[name]?.emoji ?? (name === withWhom ? persona?.emoji : undefined)}
                    name={name}
                    size={22}
                  />
                  <Text fontSize="$2" fontWeight="600" color="$color" numberOfLines={1} display="none" $sm={{ display: "flex" }}>
                    {name}
                  </Text>
                  <Box
                    render="button"
                    onClick={() => openAgent(name)}
                    aria-label={t("Remove {name} from this chat", { name })}
                    title={t("Remove {name}", { name })}
                    width={24}
                    height={24}
                    rounded={999}
                    items="center"
                    justify="center"
                    cursor="pointer"
                    hoverStyle={{ bg: "$hover" }}
                    focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                    $max-sm={{ minW: 44, minH: 44 }}
                  >
                    <X size={13} aria-hidden color="var(--soft, var(--muted-foreground))" />
                  </Box>
                </XStack>
              ))}
            </XStack>
          ) : null}
        </XStack>

        <XStack data-slot="conversation-controls" data-tauri-drag-region="false" data-no-drag="true" items="center" gap={4} shrink={0}>
          {!anonymous ? <WalletPill compact /> : null}
          {anonymous && !windowed ? (
            <XStack items="center" gap="$2">
              <Button
                size="xs"
                variant="outline"
                rounded={9999}
                px="$3"
                data-slot="header-login"
                onPress={() => {
                  if (typeof window !== "undefined") signInWithDraft(LOGIN);
                }}
              >
                {t("Log in")}
              </Button>
              <XStack display="none" $sm={{ display: "flex" }}>
                <Button
                  size="xs"
                  rounded={9999}
                  px="$3"
                  data-slot="header-signup"
                  onPress={() => {
                    if (typeof window !== "undefined") signInWithDraft(signUp());
                  }}
                >
                  {t("Sign up for free")}
                </Button>
              </XStack>
              <XStack display="flex" $sm={{ display: "none" }}>
                <Button
                  size="xs"
                  rounded={9999}
                  px="$3"
                  data-slot="header-signup-compact"
                  onPress={() => {
                    if (typeof window !== "undefined") signInWithDraft(signUp());
                  }}
                >
                  {t("Sign up")}
                </Button>
              </XStack>
            </XStack>
          ) : free && (sidebarClosed || !media.md) ? (
            <XStack
              render="button"
              data-slot="header-upgrade"
              aria-label={t("Upgrade plan")}
              items="center"
              gap="$1.5"
              px="$2"
              py="$1"
              rounded="$3"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: "$hover" }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
              $max-sm={{ minH: 44 }}
              onClick={() => outward(payUrl('/cart', { org: org(), returnUrl: window.location.href }))}
            >
              <Sparkles size={14} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize={15} lineHeight={20} fontWeight="500" color="$soft" numberOfLines={1}>
                {t("Upgrade plan")}
              </Text>
            </XStack>
          ) : null}
          {said.length > 0 ? (
            <ConversationMenu
              threads={currentThreadMap}
              active={open || currentThread.id}
              onSchedule={anonymous || forgetful ? undefined : () => setPlan(lastAsked())}
            >
              <XStack />
            </ConversationMenu>
          ) : (
            // A ghost, nothing else: the icon says the state (filled while on), the
            // name is the tooltip, as the header's other icons are (owner, 2026-10-30).
            <Tooltip>
              <TooltipTrigger asChild>
                <XStack
                  render="button"
                  data-slot="header-private-chat"
                  aria-label={t("Private chat")}
                  aria-pressed={forgetful}
                  width={32}
                  height={32}
                  items="center"
                  justify="center"
                  rounded="$3"
                  bg="transparent"
                  cursor="pointer"
                  hoverStyle={{ bg: "$hover" }}
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                  $max-sm={{ minW: 44, minH: 44 }}
                  onClick={() => setForgetful(!forgetful)}
                >
                  <Ghost size={16} strokeWidth={1.75} color={forgetful ? "var(--foreground)" : "var(--muted-foreground)"} fill={forgetful ? "currentColor" : "none"} aria-hidden />
                </XStack>
              </TooltipTrigger>
              <TooltipContent>{forgetful ? t("Private chat is on: this conversation is not saved") : t("Private chat")}</TooltipContent>
            </Tooltip>
          )}
          {open ? <Share thread={open} /> : null}
          <XStack $max-md={{ display: 'none' }}>
            <Summary
              sections={sections}
              docked={dockSummary}
              open={summaryOpen}
              onOpenChange={setSummaryOpen}
              onOpen={() => setPanel(true)}
              label={t("Summary")}
            />
          </XStack>
          {/* THE TABS' OWN CONTROL, at the header's end while they are shut;
              open, the strip beside the conversation holds it. Its mark is
              never the sidebar's: that toggle is the window's, at its top-left. */}
          <XStack $max-md={said.length > 0 || deck.tabs.length > 0 ? undefined : { display: 'none' }}>
            <PanelToggle open={panel} onToggle={() => setPanel(!panel)} />
          </XStack>
        </XStack>
      </XStack>


      {/* The frame owns the column on a laptop; this is what Chat puts in it.
          On a phone the panel is a sheet over the pane instead. */}
      {wide && aside !== null ? (
        <Side>
          <Panel side={deck} kinds={panelKinds} onHide={() => setPanel(false)} label={t("Preview")} {...browsing} />
        </Side>
      ) : null}
      {!wide && panel ? <Panel side={deck} kinds={panelKinds} sheet onHide={() => setPanel(false)} label={t("Preview")} {...browsing} /> : null}

      <XStack flex={1} minH={0} minW={0}>
        <YStack ref={talkRef} data-slot="talk" data-busy={isBusy ? "true" : "false"} flex={1} minH={0} minW={0} position="relative" overflow="hidden">
        <ChatSurface
          {...chat}
          messages={shown}
          send={guarded}
          // WHILE NOTHING HAS BEEN SAID, from a tablet up, the opening and the
          // composer are one pair centred in the pane (`center`: rows `1fr auto auto
          // 1fr`), so the heading reads close above the field and nothing stands at
          // the window's foot (owner, 2026-10-30). A phone keeps the composer at the
          // foot, over the keyboard, from the first moment; once a turn exists every
          // width does, and the transcript scrolls under it.
          center={media.md}
          // AS IT WAS WRITTEN. The package renders a turn's words plainly and
          // says so — it ships no markdown pipeline because the plugin set is the
          // surface's to choose — so an answer arrived here reading "```ts" with
          // the backticks on screen. `Prose` is the site's one renderer, reading
          // with the same `marked` the legal pages parse with and drawing every
          // token in gui elements, and the shared view draws through it too.
          // A user turn's hover action row sits under its bubble, never inside it (no dead gap in the bubble).
          turnActions={(turn) => {
            if (turn.role !== "user") return null;
            if (String(turn.id).startsWith(`${FAILED}:`)) return null;
            if (editingTurnId === turn.id) return null;
            const id = String(turn.id);
            const onBranch = anonymous || forgetful ? undefined : () => branchTurn(id);
            if (Array.isArray(turn.content)) {
              const plain = words(turn.content as Said);
              return plain.trim() ? (
                <UserTurnActions
                  text={plain}
                  turnId={id}
                  canEdit={false}
                  onBranch={onBranch}
                  onShare={() => shareMessage(plain)}
                  onQuote={() => quoteIntoComposer(plain)}
                />
              ) : null;
            }
            const text = typeof turn.content === "string" ? turn.content : "";
            if (!text) return null;
            const read = told(text);
            if (read.carried) {
              return (
                <UserTurnActions
                  text={read.text}
                  turnId={id}
                  canEdit={false}
                  onBranch={onBranch}
                  onShare={() => shareMessage(read.text)}
                  onQuote={() => quoteIntoComposer(read.text)}
                />
              );
            }
            return (
              <UserTurnActions
                text={text}
                turnId={id}
                canEdit={!isBusy}
                onEdit={() => {
                  setEditingTurnId(turn.id);
                  setEditingTurnDraft(text);
                }}
                onBranch={onBranch}
                onShare={() => shareMessage(text)}
                onQuote={() => quoteIntoComposer(text)}
              />
            );
          }}
          body={(turn) => {
            if (String(turn.id).startsWith(`${FAILED}:`)) {
              const question = shown.find((one) => one.id === String(turn.id).slice(FAILED.length + 1));
              return question ? failure(question) : null;
            }
            const isLastTurn = shown[shown.length - 1]?.id === turn.id;
            const isStreamingThisTurn = Boolean((chat.streaming || anonBusy) && isLastTurn);
            // A QUESTION THAT CARRIED PICTURES draws them beside its words.
            if (turn.role === "user" && Array.isArray(turn.content)) {
              // Files read in this window (signed out, on a host with its own engine) are drawn as the workspace's are.
              const read = filesOf(turn.content);
              if (read.length)
                return (
                  <YStack gap="$1" data-turn-id={String(turn.id)} data-turn-role={turn.role}>
                    <Carried text={askedOf(turn.content as Part[])} attached={read.map((p) => p.file!)} reused={[]} onOpen={openFile} />
                  </YStack>
                );
              const parts = partsOf(turn.content);
              return (
                <YStack gap="$1" data-turn-id={String(turn.id)} data-turn-role={turn.role}>
                  <Parts parts={parts} prose={(text) => <Prose text={text} a2uiReadOnly />} />
                </YStack>
              );
            }
            const said = typeof turn.content === "string" ? turn.content : "";
            // A QUESTION THAT CARRIED FILES draws its words and the files' chips;
            // the passages it handed the model are the model's to read, not ours.
            if (turn.role === "user" && said) {
              const read = told(said);
              if (read.carried)
                return (
                  <YStack gap="$1" data-turn-id={String(turn.id)} data-turn-role={turn.role}>
                    <Carried
                      text={read.text}
                      attached={read.carried.attached}
                      reused={read.carried.reused}
                      onOpen={openFile}
                      onSave={anonymous ? undefined : (url, id, f) => keepOne(url, id, f.name, f.type)}
                    />
                  </YStack>
                );
              if (editingTurnId === turn.id) {
                return (
                  <YStack gap="$2" width="100%" minW={0} maxW={560} data-slot="user-turn-editor">
                    <Input
                      autoFocus
                      value={editingTurnDraft}
                      onChangeText={setEditingTurnDraft}
                      aria-label={t("Edit message")}
                      borderColor="var(--border-strong)"
                      focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                      onKeyDown={(e: { key?: string; shiftKey?: boolean; nativeEvent?: { isComposing?: boolean }; preventDefault?: () => void }) => {
                        if (e.key === "Escape") {
                          e.preventDefault?.();
                          setEditingTurnId(null);
                          setEditingTurnDraft("");
                        } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                          e.preventDefault?.();
                          commitEditTurn(turn.id);
                        }
                      }}
                    />
                    <XStack gap="$1.5" justify="flex-end" flexWrap="wrap">
                      <Button
                        size="xs"
                        variant="outline"
                        rounded={999}
                        onPress={() => {
                          setEditingTurnId(null);
                          setEditingTurnDraft("");
                        }}
                      >
                        {t("Cancel")}
                      </Button>
                      <Button
                        size="xs"
                        rounded={999}
                        disabled={!editingTurnDraft.trim()}
                        onPress={() => commitEditTurn(turn.id)}
                      >
                        {t("Send")}
                      </Button>
                    </XStack>
                  </YStack>
                );
              }
              return (
                <YStack gap="$1" data-turn-id={String(turn.id)} data-turn-role={turn.role}>
                  <Prose text={said} a2uiReadOnly />
                </YStack>
              );
            }
            // WHILE THE ANSWER HAS NO WORDS YET: who is answering (the agents the
            // question addresses, or the whole cast when it names nobody), and the
            // model's reasoning as it streams (`reasoning` on the turn), dimmed and
            // cut to its last lines.
            const thought = turn.role === "assistant" && !said && chat.streaming ? ((turn as { reasoning?: string }).reasoning ?? "").trim() : "";
            const waited = slow && !thought;
            if (turn.role === "assistant" && !said && chat.streaming && (cast.length || thought || waited)) {
              const q = [...shown].reverse().find((one) => one.role === "user");
              const whom = cast.length ? addressed(words(q?.content as Said), cast) : [];
              return (
                <YStack gap="$1" data-slot="thinking">
                  <Text fontSize="$2" color="$soft">
                    {whom.length
                      ? whom.length > 1
                        ? thought
                          ? t("{names} are thinking…", { names: join(whom, t) })
                          : t("{names} are answering…", { names: join(whom, t) })
                        : thought
                          ? t("{names} is thinking…", { names: join(whom, t) })
                          : t("{names} is answering…", { names: join(whom, t) })
                      : t("Thinking…")}
                  </Text>
                  {thought ? (
                    <Text fontSize="$2" color="$soft" opacity={0.72} data-slot="thought">
                      {thought.length > THOUGHT ? `…${thought.slice(-THOUGHT).replace(/^\S*\s/, "")}` : thought}
                    </Text>
                  ) : null}
                  {waited ? (
                    <XStack data-slot="slow" items="center" gap="$2" flexWrap="wrap">
                      <Text role="status" fontSize="$2" color="$soft">
                        {t("This is taking longer than usual.")}
                      </Text>
                      <Button size="xs" variant="outline" rounded={999} $max-sm={{ minH: 44 }} onPress={stopTurn}>
                        {t("Stop")}
                      </Button>
                    </XStack>
                  ) : null}
                </YStack>
              );
            }
            const latestAssistantId = [...shown].reverse().find((one) => one.role === "assistant")?.id;
            const isLatestAssistant = turn.role === "assistant" && turn.id === latestAssistantId;
            // A CAST'S ANSWER IS SEVERAL PEOPLE'S. Each opens a line with their
            // name, as the brief asks, so each is drawn under their own face and
            // read in their own voice. A reply that names nobody is drawn whole.
            const parts = turn.role === "assistant" ? speakers(said, known) : null;
            if (parts && parts.some((part) => part.who)) {
              // Asked and silent: an agent the question addressed who has no part
              // in this reply.
              const at = shown.findIndex((one) => one.id === turn.id);
              const q = shown.slice(0, at).reverse().find((one) => one.role === "user");
              const silent =
                cast.length > 1 && !(chat.streaming && at === shown.length - 1)
                  ? addressed(words(q?.content as Said), cast).filter(
                      (name) => !parts.some((part) => part.who?.toLowerCase() === name.toLowerCase()),
                    )
                  : [];
              return (
                <YStack gap="$3" data-turn-id={String(turn.id)} data-turn-role={turn.role}>
                  {parts.map((part, i) => (
                    <YStack key={i} gap="$1.5">
                      {part.who ? (
                        <XStack items="center" gap="$2">
                          <Face src={faces[part.who]?.avatar} emoji={faces[part.who]?.emoji} name={part.who} size={20} />
                          <Text fontSize="$2" fontWeight="600" color="$ink">
                            {part.who}
                          </Text>
                        </XStack>
                      ) : null}
                      <Prose
                        text={part.text}
                        onA2UIAction={handleA2UIAction}
                        onInspectA2UI={inspectA2UI}
                        onSaveA2UI={(info) => {
                          saveA2UI(info);
                        }}
                        a2uiReadOnly={isStreamingThisTurn}
                        blockActions={
                          !isStreamingThisTurn
                            ? {
                                onQuote: quoteIntoComposer,
                                onBranch: anonymous || forgetful ? undefined : () => branchTurn(turn.id),
                                onShare: shareBlockSnippet,
                              }
                            : undefined
                        }
                      />
                      {part.text && !isStreamingThisTurn ? (
                        <AssistantTurnActions
                          text={part.text}
                          turnId={`${String(turn.id)}:${i}`}
                          latest={isLatestAssistant}
                          canRegenerate={!chat.streaming && !anonBusy}
                          onRegenerate={() => redoTurn(turn.id, { mode: "retry" })}
                          onBranch={anonymous || forgetful ? undefined : () => branchTurn(turn.id)}
                          onShare={() => shareMessage(part.text)}
                          onQuote={() => quoteIntoComposer(part.text)}
                          onOpen={opener(part.text)}
                          preview={previews(part.text)}
                          onCreateBoardCard={anonymous ? undefined : () => createBoardCardFromTurn(part.text)}
                          onSchedule={anonymous ? undefined : () => setPlan(questionOf(shown as Turn[], turn.id))}
                        />
                      ) : null}
                    </YStack>
                  ))}
                  {silent.length ? (
                    <Text fontSize="$2" color="$soft">
                      {t("No answer from {names} in this reply.", { names: join(silent, t) })}
                    </Text>
                  ) : null}
                  {byline(turn.id)}
                </YStack>
              );
            }
            const ms = (turn as unknown as { durationMs?: unknown }).durationMs;
            const worked = turn.role === "assistant" && typeof ms === "number" && ms >= 1000 ? ms : 0;
            const turnReasoning = turn.role === "assistant" ? (turn as { reasoning?: string }).reasoning : undefined;
            const turnToolCalls =
              turn.role === "assistant"
                ? (turn as unknown as { tool_calls?: ChatMessage["tool_calls"] }).tool_calls
                : undefined;
            return (
              <YStack gap="$2" data-turn-id={String(turn.id)} data-turn-role={turn.role} width="100%" minW={0}>
                {turn.role === "assistant" && !isStreamingThisTurn ? (
                  <ResearchActivity
                    worked={worked}
                    reasoning={turnReasoning}
                    toolCalls={turnToolCalls}
                    citations={extractCitations([{ id: String(turn.id), role: "assistant", content: said }])}
                  />
                ) : null}
                <Prose
                  text={said}
                  onA2UIAction={turn.role === "assistant" ? handleA2UIAction : undefined}
                  onInspectA2UI={turn.role === "assistant" ? inspectA2UI : undefined}
                  onSaveA2UI={
                    turn.role === "assistant"
                      ? (info) => {
                          saveA2UI(info);
                        }
                      : undefined
                  }
                  a2uiReadOnly={turn.role !== "assistant" || isStreamingThisTurn}
                  blockActions={
                    turn.role === "assistant" && !isStreamingThisTurn
                      ? {
                          onQuote: quoteIntoComposer,
                          onBranch: anonymous || forgetful ? undefined : () => branchTurn(turn.id),
                          onShare: shareBlockSnippet,
                        }
                      : undefined
                  }
                />
                {/* A host's engine that would not answer: Settings is where its model is chosen (the one door). */}
                {anonymous && turn.role === "assistant" && said.startsWith(LOCAL_FAILED) ? (
                  <XStack>
                    <Button size="sm" variant="outline" onClick={() => window.dispatchEvent(new CustomEvent("hanzo:anon-settings"))}>
                      {t("Open settings")}
                    </Button>
                  </XStack>
                ) : null}
                {/* Clean hover/focus-reveal monochrome action row under every completed assistant response. */}
                {turn.role === "assistant" && said && !isStreamingThisTurn ? (
                  <AssistantTurnActions
                    text={said}
                    turnId={String(turn.id)}
                    latest={isLatestAssistant}
                    canRegenerate={!chat.streaming && !anonBusy}
                    onRegenerate={() => redoTurn(turn.id, { mode: "retry" })}
                    onBranch={anonymous || forgetful ? undefined : () => branchTurn(turn.id)}
                    onShare={() => shareMessage(said)}
                    onQuote={() => quoteIntoComposer(said)}
                    onOpen={opener(said)}
                    preview={previews(said)}
                    onCreateBoardCard={anonymous ? undefined : () => createBoardCardFromTurn(said)}
                    onSchedule={anonymous ? undefined : () => setPlan(questionOf(shown as Turn[], turn.id))}
                  />
                ) : null}
                {turn.role === "assistant" && said ? byline(turn.id) : null}
              </YStack>
            );
          }}
          // The page's ONE heading, and it belongs to the empty transcript rather
          // than to a signed-out branch — the branch is gone, and the heading went
          // with it when it did. `Ask` passes its own, because the page embedding
          // it already has an `<h1>` and a second is the defect that took the
          // landings off /chat and /dev.
          empty={
            heading === null ? undefined : (
              // From a tablet up its own height, centred with the composer as one pair; on a
              // phone it stands at the foot of the height above the composer, close above it.
              <YStack data-slot="opening" items="center" justify="flex-end" width="100%" height="100%" pt="$6" pb="$2" px="$4" $max-sm={{ px: "$3", pt: "$4" }}>
                {/* THE PORTRAIT IS A DM'S, AND ONLY A DM'S. It used to draw for
                    everyone, because `withWhom || "jobs"` gave a reader who had
                    chosen nobody a 160px photograph of somebody — and the heading
                    under it said their name. A fresh /chat is not a conversation
                    with anyone yet. */}
                {cast.length > 1 ? (
                  <XStack items="center" justify="center" mb="$4">
                    {cast.map((name, i) => (
                      <Box key={name} marginInlineStart={i ? -16 : 0} rounded={40} borderWidth={2} borderColor="$background" z={cast.length - i}>
                        <Face src={faces[name]?.avatar} emoji={faces[name]?.emoji} name={name} size={72} />
                      </Box>
                    ))}
                  </XStack>
                ) : portrait ? (
                  <Box
                    width={160}
                    height={160}
                    rounded={24}
                    overflow="hidden"
                    borderWidth={1}
                    borderColor="var(--border-strong)"
                    boxShadow="var(--shadow-lg)"
                    mb="$4"
                    bg="$raised"
                  >
                    <View render={<img src={portrait} alt={withWhom} />} width="100%" height="100%" objectFit="cover" />
                  </Box>
                ) : null}

                {/* A face for an agent with no picture at all — the glyph it
                    picked, or its initial. The block above draws the picture when
                    there is one, so only one of the two ever stands here. */}
                {cast.length === 1 && !portrait ? (
                  <Box mb="$3">
                    <Face emoji={mate?.emoji ?? persona?.emoji} name={withWhom} size={72} />
                  </Box>
                ) : null}

                {cast.length === 0 && !portrait ? (
                  <Box mb="$3" data-slot="opening-mark">
                    <ProviderMark org="hanzo" size={44} ink />
                  </Box>
                ) : null}

                <Text
                  render="h1"
                  fontSize="$7"
                  lineHeight="$7"
                  fontWeight="700"
                  color="$ink"
                  text="center"
                  mb="$2"
                  $max-sm={{ fontSize: "$6", lineHeight: "$6" }}
                >
                  {join(cast, t) || heading || (firstName ? t("Good to see you, {name}. What’s next?", { name: firstName }) : t("What’s next?"))}
                </Text>

                {/* WHAT THE AGENT ROW SAYS ABOUT ITSELF, and only that. The
                    fallback under this read gave two colleagues a job title each —
                    "Engineering Lead @ Hanzo", "Admin & Founder @ Hanzo" — and
                    anyone else a blurb about product vision. Those were typed
                    here, not read from anywhere: a claim about an identifiable
                    person, shipped in the bundle, that nobody they name has seen.
                    A persona with no description gets a name and no sentence. */}
                {cast.length === 1 && (mate?.description ?? persona?.description) ? (
                  <Text
                    fontSize="$3"
                    color="$soft"
                    text="center"
                    maxW={500}
                    mb="$4"
                    lineHeight="$4"
                  >
                    {mate?.description ?? persona?.description}
                  </Text>
                ) : null}

                {/* A NEW PERSON IS ASKED, ONCE, WHAT THEY DO, and offered the skills that suit it
                    (issue 462). The card draws nothing for anyone who has said what they work on or put
                    it off, for a member who cannot add skills, and for a conversation with someone. */}
                {!anonymous && cast.length === 0 ? (
                  <YStack data-slot="opening-roles" width="100%" maxW={560} mt="$4">
                    <Roles first />
                  </YStack>
                ) : null}

              </YStack>
            )
          }
          // The transcript reads at the same measure as Composer (`--container-prose`, 48rem),
          // so user bubbles, assistant output cards, and the composer share exact left/right edges.
          gap={28}
          column={{ maxW: "var(--container-prose, 48rem)" as unknown as number, px: "$4", "$max-sm": { px: "$3" } }}
          composer={composer}
        />
          <ToBottom within={talkBox} />
        </YStack>
        {dockSummary && summaryOpen ? (
          <OutputsCard
            sections={sections}
            label={t("Summary")}
            onOpen={() => setPanel(true)}
            onClose={() => setSummaryOpen(false)}
          />
        ) : null}
      </XStack>
      <FromLibrary
        target={target}
        open={picking}
        onOpenChange={setPicking}
        onPick={(item) => {
          setPicking(false);
          void holdItem(at, via, item).catch((e: unknown) => toast.error(e instanceof Error && e.message ? e.message : t("That item could not be attached.")));
        }}
      />
      <AgentMaker />
      {carry.dialog}
      <Dialog open={anonPluginsOpen} onOpenChange={setAnonPluginsOpen}>
        <DialogContent maxW={480} width="calc(100vw - 24px)" gap="$3" data-slot="anon-plugins-dialog">
          <DialogTitle>{t("Plugins & skills")}</DialogTitle>
          <Text fontSize="$2" color="$soft">
            {t("Enable plugins and skills for this conversation, or type / and @ in the composer.")}
          </Text>
          <YStack maxH={320} overflow="scroll" gap="$1.5">
            {carry.plugins.rows.map((p) => (
              <XStack
                key={`plugin:${p.id}`}
                render="button"
                onClick={() => carry.plugins.pick(p.id)}
                items="center"
                justify="space-between"
                p="$2.5"
                rounded="$3"
                borderWidth={1}
                borderColor={p.on ? "$ink" : "$edge"}
                bg={p.on ? "$hover" : "transparent"}
                hoverStyle={{ bg: "$hover", borderColor: "var(--border-strong)" }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                $max-sm={{ minH: 44 }}
                cursor="pointer"
              >
                <XStack items="center" gap="$2.5" minW={0} flex={1}>
                  {p.icon}
                  <YStack minW={0} flex={1}>
                    <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                      {p.label}
                    </Text>
                    {p.note ? (
                      <Text fontSize="$1" color="$soft" numberOfLines={1}>
                        {p.note}
                      </Text>
                    ) : null}
                  </YStack>
                </XStack>
                <Text fontSize="$1" fontWeight="600" color={p.on ? "$ink" : "$soft"}>
                  {p.on ? t("On") : t("Plugin")}
                </Text>
              </XStack>
            ))}
            {carry.skills.rows.slice(0, 24).map((s) => (
              <XStack
                key={`skill:${s.id}`}
                render="button"
                onClick={() => carry.skills.pick(s.id)}
                items="center"
                justify="space-between"
                p="$2"
                rounded="$3"
                borderWidth={1}
                borderColor={s.on ? "$ink" : "$edge"}
                bg={s.on ? "$hover" : "transparent"}
                hoverStyle={{ bg: "$hover", borderColor: "var(--border-strong)" }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                $max-sm={{ minH: 44 }}
                cursor="pointer"
              >
                <XStack items="center" gap="$2" minW={0} flex={1}>
                  {s.icon}
                  <Text fontSize="$2" color="$ink" numberOfLines={1}>
                    /{s.label}
                  </Text>
                </XStack>
                <Text fontSize="$1" fontWeight="600" color={s.on ? "$ink" : "$soft"}>
                  {s.on ? t("On") : t("Skill")}
                </Text>
              </XStack>
            ))}
          </YStack>
        </DialogContent>
      </Dialog>
      <Dialog open={anonGateOpen} onOpenChange={setAnonGateOpen}>
        <DialogContent maxW={480} width="calc(100vw - 24px)" rounded="$6" gap="$3.5">
          <DialogTitle>{t("Sign in to continue chatting")}</DialogTitle>
          <Text fontSize="$3" color="$soft" lineHeight="$4">
            {t("Sign in or create a free Hanzo account to save this conversation and continue chatting.")}
          </Text>
          <YStack gap="$2" pt="$1">
            <Button variant="primary" size="lg" width="100%" onPress={() => signInWithDraft(signUp())}>
              {t("Create free account")}
            </Button>
            <Button variant="outline" size="default" width="100%" onPress={() => signInWithDraft(LOGIN)}>
              {t("Sign in")}
            </Button>
          </YStack>
          <YStack gap="$2" pt="$2.5" borderTopWidth={1} borderColor="$borderColor">
            <Text fontSize="$1" fontWeight="500" color="$soft">
              {t("Need more capacity? Upgrade anytime")}
            </Text>
            <XStack gap="$2" flexWrap="wrap">
              {(
                [
                  ["Go", "Pro"],
                  ["Dev", "Max"],
                ] as const
              ).flat().map((label) => (
                <XStack
                  key={label}
                  render="button"
                  onClick={() => {
                    setAnonGateOpen(false);
                    requestUpgrade({ tier: label.toLowerCase() });
                  }}
                  flex={1}
                  minW={88}
                  px="$2.5"
                  py="$2"
                  rounded="$4"
                  borderWidth={1}
                  borderColor="var(--border-strong)"
                  items="center"
                  justify="center"
                  cursor="pointer"
                  transition="quickest"
                  hoverStyle={{ bg: "$hover", borderColor: "$ink" }}
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: "solid", outlineColor: "var(--ring)" }}
                  $max-sm={{ minH: 44 }}
                >
                  <Text fontSize="$2" fontWeight="600" color="$ink">
                    {label}
                  </Text>
                </XStack>
              ))}
            </XStack>
          </YStack>
        </DialogContent>
      </Dialog>
      <Dialog
        open={lightbox !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setLightbox(null);
        }}
      >
        <DialogContent
          data-slot="image-lightbox"
          showCloseButton={false}
          maxW={900}
          width="calc(100vw - 24px)"
          maxH="90dvh"
          p="$4"
          gap="$3"
          rounded="$5"
          bg="var(--popover)"
          borderWidth={1}
          borderColor="var(--border-strong)"
        >
          <XStack items="center" justify="space-between" gap="$3">
            <DialogTitle fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1} flex={1} minW={0}>
              {lightbox?.name ?? t("Image preview")}
            </DialogTitle>
            <XStack items="center" gap="$2" shrink={0}>
              <Button
                size="sm"
                variant="outline"
                rounded={999}
                borderColor="var(--border-strong)"
                disabled={!lightbox?.url}
                $max-sm={{ minH: 44 }}
                onPress={downloadLightbox}
              >
                <Download size={14} aria-hidden />
                {t("Download")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                rounded={999}
                borderColor="var(--border-strong)"
                aria-label={t("Close")}
                $max-sm={{ minH: 44 }}
                onPress={() => setLightbox(null)}
              >
                <X size={14} aria-hidden />
                {t("Close")}
              </Button>
            </XStack>
          </XStack>
          <YStack
            items="center"
            justify="center"
            width="100%"
            minH={220}
            maxH="72dvh"
            overflow="hidden"
            rounded="$4"
            bg="var(--background)"
            borderWidth={1}
            borderColor="var(--border)"
            p="$2"
          >
            {lightbox?.url ? (
              <View
                render={<img src={lightbox.url} alt={lightbox.name} />}
                maxW="100%"
                maxH="68dvh"
                objectFit="contain"
                display="block"
                rounded="$3"
              />
            ) : (
              <Text fontSize="$2" color="$soft">
                {t("Loading preview…")}
              </Text>
            )}
          </YStack>
        </DialogContent>
      </Dialog>
      <Delete
        noun="chat"
        t={deleting ? [deleting] : []}
        unsaved={anonymous || forgetful || !(mine || open)}
        open={deleting !== null}
        onOpenChange={(o) => {
          if (!o) setDeleting(null);
        }}
        remove={([one]) => {
          if (!anonymous && !forgetful && (mine || open)) {
            void threadActions.remove(one).then((ok) => {
              if (ok) emptyOpen();
            });
          } else {
            apply.current([]);
            emptyOpen();
          }
        }}
      />
      <ShareDialog
        thread={open}
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
      />
      <Upgrade ask={ask} onClose={() => setAsk(null)} />
      {again.dialog}
      {pay.dialog}
      {scheduling.dialog}
      <NeedMoreUsageModal
        open={needMoreUsageOpen}
        onClose={() => {
          setNeedMoreUsageOpen(false);
          setBuyWrong("");
        }}
        resetsAt={pause?.resets_at ?? simulatedResetAt}
        error={buyWrong}
        busy={buying}
        onBuyCredits={buyCredits}
        onSetupTeam={() => {
          const here = typeof window !== "undefined" ? window.location.href : undefined;
          const url = payUrl("/cart", { plan: "team", quantity: "5", org: org(), returnUrl: here });
          setNeedMoreUsageOpen(false);
          if (typeof window !== "undefined") outward(url);
        }}
      />
      {/* The banner is drawn, not announced: this region stays mounted, so the
          message it is handed is what a screen reader hears. */}
      <VisuallyHidden role="status" aria-live="polite" data-slot="limited-said">
        <Text>{banner?.message ?? ""}</Text>
      </VisuallyHidden>
    </YStack>
  );
}
