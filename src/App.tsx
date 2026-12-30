import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Bell,
  BookOpen,
  CalendarDays,
  FolderPlus,
  Heart,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Share,
  ShieldCheck,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebase';
import {
  ROOT_ADMIN_EMAIL,
  type AccentColor,
  type Aisle,
  type AllowedUser,
  type Collection,
  type GroceryItem,
  type ImportReport,
  type ImportReportMode,
  type MealPlanEntry,
  type MealSlot,
  type Recipe,
  type RecipeDraft,
  type UnitSystem,
} from './types';
import {
  convertBetweenCompatibleUnits,
  makeId,
  normalizeGroceryKey,
  normalizeGroceryUnit,
  recipeToDraft,
} from './utils/recipeEngine';
import { parseBrowserRecipePayload } from './utils/browserRecipeImport';
import { COVER_ART_MAP, SAMPLE_COLLECTIONS, SAMPLE_RECIPES } from './utils/sampleRecipes';
import { AdminPanel } from './components/AdminPanel';
import { RecipeCover, SquiggleUnderline, WavyDivider } from './components/Doodles';
import { GroceriesView } from './components/GroceriesView';
import { ImportModal } from './components/ImportModal';
import { MealPlanView } from './components/MealPlanView';
import { OfflineBanner, ShareSetupModal } from './components/PWAHelpers';
import { RecipeDetail } from './components/RecipeDetail';

type ActiveTab = 'recipes' | 'plan' | 'groceries' | 'admin';

const PENDING_IMPORT_KEY = 'chefrot_pending_import';

interface DeepLinkPayload {
  url: string;
  caption: string;
  recipeJson: string;
  pastePrompt: boolean;
  emptyImportParam: boolean;
}

function extractFirstUrl(value: string): string {
  const match = value.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return '';
  return match[0].replace(/[),.;!?]+$/, '');
}

function decodeSafely(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function readDeepLinkParams(): DeepLinkPayload {
  const empty: DeepLinkPayload = {
    url: '',
    caption: '',
    recipeJson: '',
    pastePrompt: false,
    emptyImportParam: false,
  };
  if (typeof window === 'undefined') return empty;

  const rawSearch = window.location.search || '';
  const rawHash = window.location.hash || '';
  const hashQuery = rawHash.includes('?') ? rawHash.slice(rawHash.indexOf('?')) : '';
  const querySource = rawSearch || hashQuery;

  const hasImportKey = /[?&](?:import|url|link|reel)=/i.test(querySource);
  const params = new URLSearchParams(querySource);

  const recipeJson = (params.get('recipe') || '').trim();
  if (recipeJson) {
    return {
      url: '',
      caption: '',
      recipeJson,
      pastePrompt: false,
      emptyImportParam: false,
    };
  }

  const pasteFlag = params.get('paste');
  if (pasteFlag === '1' || pasteFlag === 'true') {
    return {
      url: '',
      caption: '',
      recipeJson: '',
      pastePrompt: true,
      emptyImportParam: false,
    };
  }

  // Support simple 1-action iPhone Shortcuts without URL Encode by reading raw ?import=https://...
  let sharedUrl = '';
  const importMatch = querySource.match(/[?&](?:import|url|link|reel)=([^]*)$/i);
  if (importMatch) {
    const rest = importMatch[1].split(/&(?:caption|text|title)=/i)[0].trim();
    const decodedRest = decodeSafely(rest).trim();
    if (/^https?:\/\//i.test(rest)) {
      sharedUrl = extractFirstUrl(rest) || rest;
    } else if (/^https?:\/\//i.test(decodedRest)) {
      sharedUrl = extractFirstUrl(decodedRest) || decodedRest;
    } else {
      sharedUrl = extractFirstUrl(decodedRest) || decodedRest;
    }
  }

  if (!sharedUrl) {
    const fallback =
      params.get('import') || params.get('url') || params.get('link') || params.get('reel') || '';
    sharedUrl = extractFirstUrl(fallback.trim()) || fallback.trim();
  }

  // Final cleanup in case share sheet sent a bare URL wrapped in text or spaces
  if (sharedUrl && !/^https?:\/\//i.test(sharedUrl)) {
    const extracted = extractFirstUrl(sharedUrl);
    if (extracted) sharedUrl = extracted;
  }

  const sharedText = (params.get('caption') || params.get('text') || '').trim();
  if (!sharedUrl && sharedText) {
    sharedUrl = extractFirstUrl(sharedText);
  }

  if (sharedUrl || sharedText) {
    return {
      url: sharedUrl,
      caption: sharedText,
      recipeJson: '',
      pastePrompt: false,
      emptyImportParam: false,
    };
  }

  return {
    url: '',
    caption: '',
    recipeJson: '',
    pastePrompt: false,
    emptyImportParam: hasImportKey,
  };
}

// Strip undefined properties so Firestore rules & SDK stay spotless
function cleanObject<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          item && typeof item === 'object' ? cleanObject(item as Record<string, unknown>) : item
        );
      } else if (
        v &&
        typeof v === 'object' &&
        Object.getPrototypeOf(v) === Object.prototype
      ) {
        out[k] = cleanObject(v as Record<string, unknown>);
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessState, setAccessState] = useState<'checking' | 'allowed' | 'denied'>('checking');
  const [accessNonce, setAccessNonce] = useState(0);

  const [tab, setTab] = useState<ActiveTab>('recipes');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(() => {
    try {
      return (localStorage.getItem('chefrot_units') as UnitSystem) === 'metric' ? 'metric' : 'us';
    } catch {
      return 'us';
    }
  });

  // Firestore synced state
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [mealPlan, setMealPlan] = useState<MealPlanEntry[]>([]);
  const [groceryItems, setGroceryItems] = useState<GroceryItem[]>([]);
  const [allowedUsers, setAllowedUsers] = useState<AllowedUser[]>([]);
  const [loadingWhitelist, setLoadingWhitelist] = useState(false);
  const [importReports, setImportReports] = useState<ImportReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [adminSection, setAdminSection] = useState<'whitelist' | 'reports'>('whitelist');
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  // Modals & sheets
  const [importOpen, setImportOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<RecipeDraft | null>(null);
  const [deepLinkUrl, setDeepLinkUrl] = useState('');
  const [deepLinkCaption, setDeepLinkCaption] = useState('');
  const [deepLinkAutoParse, setDeepLinkAutoParse] = useState(false);
  const [deepLinkRecipeDraft, setDeepLinkRecipeDraft] = useState<RecipeDraft | null>(null);
  const [deepLinkPastePrompt, setDeepLinkPastePrompt] = useState(false);
  const [emptyShareWarning, setEmptyShareWarning] = useState(false);
  const [shareSetupOpen, setShareSetupOpen] = useState(false);
  const [newCollectionOpen, setNewCollectionOpen] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColAccent, setNewColAccent] = useState<AccentColor>('terracotta');
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  // Capture Apple Shortcut / Bookmarklet / Android Share Target deep links
  useEffect(() => {
    const incoming = readDeepLinkParams();
    if (incoming.recipeJson) {
      const parsedDraft = parseBrowserRecipePayload(incoming.recipeJson);
      if (parsedDraft) {
        setDeepLinkRecipeDraft(parsedDraft);
        try {
          sessionStorage.setItem(
            PENDING_IMPORT_KEY,
            JSON.stringify({ recipeJson: incoming.recipeJson })
          );
        } catch {
          // ignore storage restrictions
        }
      } else {
        setDeepLinkPastePrompt(true);
      }
      return;
    }

    if (incoming.pastePrompt) {
      setDeepLinkPastePrompt(true);
      try {
        sessionStorage.setItem(PENDING_IMPORT_KEY, JSON.stringify({ pastePrompt: true }));
      } catch {
        // ignore storage restrictions
      }
      return;
    }

    if (incoming.url || incoming.caption) {
      setDeepLinkUrl(incoming.url);
      setDeepLinkCaption(incoming.caption);
      setDeepLinkAutoParse(true);
      try {
        sessionStorage.setItem(
          PENDING_IMPORT_KEY,
          JSON.stringify({ url: incoming.url, caption: incoming.caption })
        );
      } catch {
        // ignore storage restrictions
      }
      return;
    }

    if (incoming.emptyImportParam) {
      setEmptyShareWarning(true);
      return;
    }

    // Restore a pending shared link if sign-in triggered a reload on iOS
    try {
      const savedRaw = sessionStorage.getItem(PENDING_IMPORT_KEY);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw) as {
          url?: string;
          caption?: string;
          recipeJson?: string;
          pastePrompt?: boolean;
        };
        if (saved.recipeJson) {
          const parsedDraft = parseBrowserRecipePayload(saved.recipeJson);
          if (parsedDraft) {
            setDeepLinkRecipeDraft(parsedDraft);
            return;
          }
        }
        if (saved.pastePrompt) {
          setDeepLinkPastePrompt(true);
          return;
        }
        if (saved.url || saved.caption) {
          setDeepLinkUrl(saved.url || '');
          setDeepLinkCaption(saved.caption || '');
          setDeepLinkAutoParse(true);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const normalizedEmail = (user?.email || '').trim().toLowerCase();
  const isAdmin = Boolean(user?.emailVerified && normalizedEmail === ROOT_ADMIN_EMAIL);

  // Open import modal automatically after sign-in if a deep link arrived AND user is whitelisted
  useEffect(() => {
    if (!user || accessState !== 'allowed') return;

    if (deepLinkRecipeDraft || deepLinkPastePrompt || deepLinkUrl || deepLinkCaption) {
      setEditingDraft(null);
      setImportOpen(true);
      try {
        sessionStorage.removeItem(PENDING_IMPORT_KEY);
      } catch {
        // ignore
      }
      if (window.location.search || window.location.hash.includes('?')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      return;
    }

    if (emptyShareWarning) {
      setEmptyShareWarning(false);
      if (window.location.search || window.location.hash.includes('?')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      setToast('No link received — check that your Shortcut adds the link right after /?import=.');
      window.setTimeout(() => {
        setToast((curr) =>
          curr === 'No link received — check that your Shortcut adds the link right after /?import=.'
            ? null
            : curr
        );
      }, 4500);
    }
  }, [
    user,
    accessState,
    deepLinkRecipeDraft,
    deepLinkPastePrompt,
    deepLinkUrl,
    deepLinkCaption,
    emptyShareWarning,
  ]);

  // Startup connection check & Auth listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setAccessState('checking');
        setRecipes([]);
        setCollections([]);
        setMealPlan([]);
        setGroceryItems([]);
        setAllowedUsers([]);
        setLoadingLibrary(false);
        setTab('recipes');
      }
    });
    return unsub;
  }, []);

  // Verify Google account against the Firestore whitelist (root admin is always allowed)
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    const verifyAccess = async () => {
      setAccessState('checking');
      if (!user.emailVerified || !normalizedEmail) {
        if (!cancelled) setAccessState('denied');
        return;
      }
      if (normalizedEmail === ROOT_ADMIN_EMAIL) {
        if (!cancelled) setAccessState('allowed');
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'allowedUsers', normalizedEmail));
        if (!cancelled) {
          setAccessState(snap.exists() ? 'allowed' : 'denied');
        }
      } catch {
        if (!cancelled) {
          setAccessState('denied');
        }
      }
    };

    verifyAccess();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, normalizedEmail, accessNonce]);

  // Persist unit preference locally
  const handleUnitChange = (u: UnitSystem) => {
    setUnitSystem(u);
    try {
      localStorage.setItem('chefrot_units', u);
    } catch {
      // ignore
    }
  };

  // Attach bounded per-user Firestore listeners ONLY when authenticated AND whitelisted
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || accessState !== 'allowed') return;
    setLoadingLibrary(true);

    const recipesPath = `users/${uid}/recipes`;
    const colsPath = `users/${uid}/collections`;
    const planPath = `users/${uid}/mealPlan`;
    const groceryPath = `users/${uid}/groceryItems`;

    const unsubRecipes = onSnapshot(
      query(collection(db, recipesPath), where('ownerId', '==', uid), limit(120)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Recipe, 'id'>) }));
        setRecipes(list);
        setLoadingLibrary(false);
      },
      (err) => {
        setLoadingLibrary(false);
        handleFirestoreError(err, OperationType.LIST, recipesPath);
      }
    );

    const unsubCols = onSnapshot(
      query(collection(db, colsPath), where('ownerId', '==', uid), limit(40)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Collection, 'id'>) }))
          .sort((a, b) => a.sortOrder - b.sortOrder);
        setCollections(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, colsPath)
    );

    const unsubPlan = onSnapshot(
      query(collection(db, planPath), where('ownerId', '==', uid), limit(120)),
      (snap) => {
        setMealPlan(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MealPlanEntry, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, planPath)
    );

    const unsubGroceries = onSnapshot(
      query(collection(db, groceryPath), where('ownerId', '==', uid), limit(250)),
      (snap) => {
        setGroceryItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroceryItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, groceryPath)
    );

    return () => {
      unsubRecipes();
      unsubCols();
      unsubPlan();
      unsubGroceries();
    };
  }, [authReady, uid, accessState]);

  // Attach whitelist listener ONLY for the verified root admin
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || accessState !== 'allowed') {
      setAllowedUsers([]);
      setLoadingWhitelist(false);
      return;
    }
    setLoadingWhitelist(true);
    const unsub = onSnapshot(
      query(collection(db, 'allowedUsers'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AllowedUser, 'id'>) }))
          .sort((a, b) => a.email.localeCompare(b.email));
        setAllowedUsers(list);
        setLoadingWhitelist(false);
      },
      (err) => {
        setLoadingWhitelist(false);
        handleFirestoreError(err, OperationType.LIST, 'allowedUsers');
      }
    );
    return unsub;
  }, [authReady, uid, isAdmin, accessState]);

  // Attach import reports listener ONLY for the verified root admin
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || accessState !== 'allowed') {
      setImportReports([]);
      setLoadingReports(false);
      return;
    }
    setLoadingReports(true);
    const unsub = onSnapshot(
      query(collection(db, 'importReports'), limit(100)),
      (snap) => {
        const toMillis = (v: unknown): number => {
          if (v && typeof v === 'object' && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
            return (v as { toMillis: () => number }).toMillis();
          }
          return 0;
        };
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ImportReport, 'id'>) }))
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
            return toMillis(b.createdAt) - toMillis(a.createdAt);
          });
        setImportReports(list);
        setLoadingReports(false);
      },
      (err) => {
        setLoadingReports(false);
        handleFirestoreError(err, OperationType.LIST, 'importReports');
      }
    );
    return unsub;
  }, [authReady, uid, isAdmin, accessState]);

  const openReportsCount = useMemo(
    () => importReports.filter((r) => r.status === 'open').length,
    [importReports]
  );

  // --- Admin Whitelist Actions ---
  const handleAddAllowedUser = async (email: string, note: string) => {
    if (!uid || !isAdmin) return;
    const cleanEmail = email.trim().toLowerCase();
    const path = `allowedUsers/${cleanEmail}`;
    try {
      await setDoc(
        doc(db, 'allowedUsers', cleanEmail),
        cleanObject({
          email: cleanEmail,
          addedByUid: uid,
          addedByEmail: normalizedEmail,
          note: note ? note.slice(0, 140) : undefined,
          createdAt: serverTimestamp(),
        })
      );
      showToast(`Added ${cleanEmail} to whitelist.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleRemoveAllowedUser = async (entry: AllowedUser) => {
    if (!uid || !isAdmin || entry.email === ROOT_ADMIN_EMAIL) return;
    const path = `allowedUsers/${entry.id}`;
    try {
      await deleteDoc(doc(db, 'allowedUsers', entry.id));
      showToast(`Removed ${entry.email} from whitelist.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // --- Import Issue Report Actions ---
  const handleSubmitImportReport = async (payload: {
    sourceUrl?: string;
    description: string;
    importMode: ImportReportMode;
    recipeTitle?: string;
    captionSnippet?: string;
  }) => {
    if (!uid || !normalizedEmail) {
      throw new Error('Please sign in first to send a report.');
    }
    const reportId = makeId('rep');
    const path = `importReports/${reportId}`;
    try {
      await setDoc(
        doc(db, 'importReports', reportId),
        cleanObject({
          reporterUid: uid,
          reporterEmail: normalizedEmail,
          sourceUrl: payload.sourceUrl ? payload.sourceUrl.slice(0, 1000) : undefined,
          description: payload.description.slice(0, 1500),
          importMode: payload.importMode,
          recipeTitle: payload.recipeTitle ? payload.recipeTitle.slice(0, 160) : undefined,
          captionSnippet: payload.captionSnippet ? payload.captionSnippet.slice(0, 1000) : undefined,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      showToast('Report sent — thanks for letting us know!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
      throw err;
    }
  };

  const handleToggleReportStatus = async (report: ImportReport) => {
    if (!uid || !isAdmin) return;
    const nextStatus = report.status === 'open' ? 'resolved' : 'open';
    const path = `importReports/${report.id}`;
    try {
      await updateDoc(doc(db, 'importReports', report.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      showToast(nextStatus === 'resolved' ? 'Marked report resolved.' : 'Reopened report.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteReport = async (report: ImportReport) => {
    if (!uid || !isAdmin) return;
    const path = `importReports/${report.id}`;
    try {
      await deleteDoc(doc(db, 'importReports', report.id));
      showToast('Deleted report.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // --- Auth actions ---
  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled.';
      setAuthError(msg);
    }
  };

  const handleSignOut = async () => {
    setSelectedRecipeId(null);
    await signOut(auth);
  };

  // --- Recipe CRUD ---
  const saveRecipe = async (draft: RecipeDraft) => {
    if (!uid) return;
    const id = draft.id || makeId('rcp');
    const path = `users/${uid}/recipes/${id}`;
    const isUpdate = Boolean(draft.id);

    const payload = cleanObject({
      ownerId: uid,
      title: draft.title.slice(0, 160),
      description: draft.description ? draft.description.slice(0, 600) : undefined,
      sourceUrl: draft.sourceUrl ? draft.sourceUrl.slice(0, 1000) : undefined,
      creatorHandle: draft.creatorHandle ? draft.creatorHandle.slice(0, 100) : undefined,
      extractionSource: draft.extractionSource,
      coverImageKey: (draft.coverImageKey || 'other').slice(0, 80),
      prepMinutes: draft.prepMinutes,
      cookMinutes: draft.cookMinutes,
      baseServings: Math.max(0.25, Math.min(200, draft.baseServings || 4)),
      ingredients: draft.ingredients.slice(0, 80),
      steps: draft.steps.slice(0, 60),
      nutrition: draft.nutrition,
      tags: draft.tags.slice(0, 20),
      collectionIds: draft.collectionIds.slice(0, 20),
      isFavorite: draft.isFavorite,
      notes: draft.notes ? draft.notes.slice(0, 2000) : undefined,
      updatedAt: serverTimestamp(),
      ...(isUpdate ? {} : { createdAt: serverTimestamp() }),
    });

    try {
      if (isUpdate) {
        await updateDoc(doc(db, 'users', uid, 'recipes', id), payload);
        showToast('Saved recipe changes!');
      } else {
        await setDoc(doc(db, 'users', uid, 'recipes', id), payload);
        setSelectedRecipeId(id);
        setTab('recipes');
        showToast('Added to your cookbook!');
      }
      setDeepLinkUrl('');
      setDeepLinkCaption('');
    } catch (err) {
      handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  };

  const toggleFavorite = async (recipe: Recipe) => {
    if (!uid) return;
    const path = `users/${uid}/recipes/${recipe.id}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'recipes', recipe.id), {
        isFavorite: !recipe.isFavorite,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const deleteRecipe = async (recipe: Recipe) => {
    if (!uid) return;
    const path = `users/${uid}/recipes/${recipe.id}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'recipes', recipe.id));
      setSelectedRecipeId(null);
      showToast('Removed from cookbook.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // --- Sample Seeder (explicit user click only) ---
  const handleLoadSamples = async () => {
    if (!uid || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      const colIds: string[] = [];

      SAMPLE_COLLECTIONS.forEach((col, idx) => {
        const cid = makeId(`col${idx}`);
        colIds.push(cid);
        batch.set(doc(db, 'users', uid, 'collections', cid), {
          ownerId: uid,
          name: col.name,
          description: col.description,
          accent: col.accent,
          sortOrder: col.sortOrder,
          createdAt: serverTimestamp(),
        });
      });

      const assignmentMap = [[colIds[0]], [colIds[0], colIds[1]], [colIds[1]], [colIds[2]]];
      SAMPLE_RECIPES.forEach((r, idx) => {
        const rid = makeId(`rcp${idx}`);
        batch.set(
          doc(db, 'users', uid, 'recipes', rid),
          cleanObject({
            ownerId: uid,
            title: r.title,
            description: r.description,
            sourceUrl: r.sourceUrl,
            creatorHandle: r.creatorHandle,
            extractionSource: r.extractionSource,
            coverImageKey: r.coverImageKey,
            prepMinutes: r.prepMinutes,
            cookMinutes: r.cookMinutes,
            baseServings: r.baseServings,
            ingredients: r.ingredients,
            steps: r.steps,
            nutrition: r.nutrition,
            tags: r.tags,
            collectionIds: assignmentMap[idx] || [],
            isFavorite: r.isFavorite,
            notes: r.notes,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      });

      await batch.commit();
      showToast('Loaded 4 illustrated starter recipes!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/recipes`);
    } finally {
      setSeeding(false);
    }
  };

  // --- Collections CRUD ---
  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !newColName.trim()) return;
    const cid = makeId('col');
    try {
      await setDoc(doc(db, 'users', uid, 'collections', cid), {
        ownerId: uid,
        name: newColName.trim().slice(0, 60),
        accent: newColAccent,
        sortOrder: collections.length + 1,
        createdAt: serverTimestamp(),
      });
      setNewColName('');
      setNewCollectionOpen(false);
      showToast('Collection created!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}/collections/${cid}`);
    }
  };

  const handleDeleteCollection = async (col: Collection) => {
    if (!uid) return;
    try {
      await deleteDoc(doc(db, 'users', uid, 'collections', col.id));
      if (selectedCollectionId === col.id) setSelectedCollectionId('all');
      showToast(`Deleted "${col.name}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/collections/${col.id}`);
    }
  };

  // --- Meal Plan CRUD ---
  const addMealPlanEntry = async (
    recipe: Recipe,
    dateKey: string,
    slot: MealSlot,
    servings: number
  ) => {
    if (!uid) return;
    const id = makeId('mp');
    try {
      await setDoc(doc(db, 'users', uid, 'mealPlan', id), {
        ownerId: uid,
        dateKey,
        slot,
        recipeId: recipe.id,
        recipeTitle: recipe.title.slice(0, 160),
        servings: Math.max(0.25, Math.min(100, servings)),
        createdAt: serverTimestamp(),
      });
      showToast(`Scheduled "${recipe.title}" for ${slot}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}/mealPlan/${id}`);
    }
  };

  const removeMealPlanEntry = async (entry: MealPlanEntry) => {
    if (!uid) return;
    try {
      await deleteDoc(doc(db, 'users', uid, 'mealPlan', entry.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/mealPlan/${entry.id}`);
    }
  };

  // --- Smart Grocery Merger (batches writes cleanly) ---
  const mergeRecipesIntoGroceries = async (
    itemsToMerge: Array<{ recipe: Recipe; scale: number }>
  ) => {
    if (!uid || itemsToMerge.length === 0) return;

    const existingByKey = new Map<string, GroceryItem>();
    for (const item of groceryItems) {
      existingByKey.set(normalizeGroceryKey(item.name, item.unit || ''), item);
    }

    const batch = writeBatch(db);
    let addedCount = 0;

    for (const { recipe, scale } of itemsToMerge) {
      for (const ing of recipe.ingredients) {
        if (!ing.item.trim()) continue;
        const unit = normalizeGroceryUnit(ing.unit || '');
        const key = normalizeGroceryKey(ing.item, unit);
        const scaledAmt = ing.amount ? Math.round(ing.amount * scale * 100) / 100 : undefined;
        const prev = existingByKey.get(key);

        if (prev) {
          let nextAmount = prev.amount;
          let nextUnit = prev.unit || '';
          if (scaledAmt !== undefined) {
            if (prev.amount !== undefined && prev.amount !== null) {
              const converted = convertBetweenCompatibleUnits(scaledAmt, unit, prev.unit || '');
              const toAdd = converted !== null ? converted : scaledAmt;
              nextAmount = Math.round((prev.amount + toAdd) * 100) / 100;
            } else {
              nextAmount = scaledAmt;
              nextUnit = unit;
            }
          }
          const nextIds = prev.sourceRecipeIds.includes(recipe.id)
            ? prev.sourceRecipeIds
            : [...prev.sourceRecipeIds, recipe.id].slice(0, 30);
          const nextTitles = prev.sourceRecipeTitles.includes(recipe.title)
            ? prev.sourceRecipeTitles
            : [...prev.sourceRecipeTitles, recipe.title].slice(0, 30);

          const updated: GroceryItem = {
            ...prev,
            amount: nextAmount,
            unit: nextUnit,
            checked: false,
            sourceRecipeIds: nextIds,
            sourceRecipeTitles: nextTitles,
          };
          existingByKey.set(key, updated);

          batch.update(
            doc(db, 'users', uid, 'groceryItems', prev.id),
            cleanObject({
              name: prev.name,
              amount: nextAmount,
              unit: nextUnit || undefined,
              aisle: prev.aisle,
              checked: false,
              sourceRecipeIds: nextIds,
              sourceRecipeTitles: nextTitles,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          const gid = makeId('gro');
          const fresh: GroceryItem = {
            id: gid,
            ownerId: uid,
            name: ing.item.slice(0, 140),
            amount: scaledAmt,
            unit: unit.slice(0, 40),
            aisle: ing.aisle,
            checked: false,
            sourceRecipeIds: [recipe.id],
            sourceRecipeTitles: [recipe.title.slice(0, 160)],
          };
          existingByKey.set(key, fresh);
          batch.set(
            doc(db, 'users', uid, 'groceryItems', gid),
            cleanObject({
              ownerId: uid,
              name: fresh.name,
              amount: fresh.amount,
              unit: fresh.unit || undefined,
              aisle: fresh.aisle,
              checked: false,
              sourceRecipeIds: fresh.sourceRecipeIds,
              sourceRecipeTitles: fresh.sourceRecipeTitles,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          addedCount++;
        }
      }
    }

    try {
      await batch.commit();
      showToast(
        addedCount > 0
          ? `Added ${addedCount} new item${addedCount === 1 ? '' : 's'} to groceries!`
          : 'Merged quantities into your grocery list!'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/groceryItems`);
    }
  };

  const handleToggleGrocery = async (item: GroceryItem) => {
    if (!uid) return;
    try {
      await updateDoc(doc(db, 'users', uid, 'groceryItems', item.id), {
        checked: !item.checked,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/groceryItems/${item.id}`);
    }
  };

  const handleAddCustomGrocery = async (name: string, aisle: Aisle) => {
    if (!uid) return;
    const gid = makeId('gro');
    try {
      await setDoc(doc(db, 'users', uid, 'groceryItems', gid), {
        ownerId: uid,
        name: name.slice(0, 140),
        aisle,
        checked: false,
        sourceRecipeIds: [],
        sourceRecipeTitles: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}/groceryItems/${gid}`);
    }
  };

  const handleDeleteGrocery = async (item: GroceryItem) => {
    if (!uid) return;
    try {
      await deleteDoc(doc(db, 'users', uid, 'groceryItems', item.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/groceryItems/${item.id}`);
    }
  };

  const handleClearCheckedGroceries = async () => {
    if (!uid) return;
    const checked = groceryItems.filter((i) => i.checked);
    if (checked.length === 0) return;
    const batch = writeBatch(db);
    checked.forEach((i) => batch.delete(doc(db, 'users', uid, 'groceryItems', i.id)));
    try {
      await batch.commit();
      showToast(`Cleared ${checked.length} checked item${checked.length === 1 ? '' : 's'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/groceryItems`);
    }
  };

  const handleClearAllGroceries = async () => {
    if (!uid || groceryItems.length === 0) return;
    const count = groceryItems.length;
    try {
      for (let start = 0; start < groceryItems.length; start += 450) {
        const batch = writeBatch(db);
        groceryItems
          .slice(start, start + 450)
          .forEach((i) => batch.delete(doc(db, 'users', uid, 'groceryItems', i.id)));
        await batch.commit();
      }
      showToast(`Removed all ${count} item${count === 1 ? '' : 's'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/groceryItems`);
    }
  };

  // --- Filtered Recipes & Available Tags ---
  const allTags = useMemo(() => {
    const s = new Set<string>();
    recipes.forEach((r) => r.tags.forEach((t) => s.add(t)));
    return Array.from(s).sort();
  }, [recipes]);

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      if (onlyFavorites && !r.isFavorite) return false;
      if (selectedCollectionId !== 'all' && !r.collectionIds.includes(selectedCollectionId)) {
        return false;
      }
      if (selectedTag !== 'all' && !r.tags.includes(selectedTag)) return false;
      if (q) {
        const hay = [
          r.title,
          r.creatorHandle || '',
          r.description || '',
          ...r.tags,
          ...r.ingredients.map((i) => i.item),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recipes, onlyFavorites, selectedCollectionId, selectedTag, searchQuery]);

  const selectedRecipe = useMemo(
    () => recipes.find((r) => r.id === selectedRecipeId) || null,
    [recipes, selectedRecipeId]
  );

  // --- Loading Boot State ---
  if (!authReady) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-6">
        <p className="font-display text-xl text-walnut">Opening ChefRot…</p>
      </div>
    );
  }

  // --- Signed-Out Illustrated Welcome Screen ---
  if (!user) {
    return (
      <div className="min-h-screen bg-cream flex flex-col">
        <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
          <span className="font-display text-2xl font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
            ChefRot
          </span>
          <button
            onClick={() => setShareSetupOpen(true)}
            className="text-sm font-medium text-walnut hover:text-ink transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            iPhone Setup
          </button>
        </header>

        <main className="flex-1 flex items-center">
          <div className="max-w-6xl mx-auto px-6 py-8 md:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold text-salt mb-3">
                Reel-to-recipe cookbook · Instant local parsing
              </p>
              <h1 className="text-4xl sm:text-5xl font-semibold text-ink leading-[1.08] tracking-tight">
                Rescue every tasty Reel from your{' '}
                <span className="relative inline-block">
                  saved folder
                  <SquiggleUnderline color="#C84B31" className="absolute left-0 -bottom-1.5" />
                </span>
              </h1>
              <p className="text-base text-walnut leading-relaxed mt-6 max-w-md">
                Paste Instagram captions, linked food blogs, or scan on-screen Reel text right on your iPhone. Sync your recipes, meal plan, and smart grocery list anywhere.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={handleSignIn}
                  className="sketch-btn-primary px-6 py-3.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2.5 min-h-[50px]"
                >
                  Continue with Google
                </button>
                <button
                  onClick={() => setShareSetupOpen(true)}
                  className="sketch-btn-secondary px-5 py-3.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 min-h-[50px]"
                >
                  <Share className="w-4 h-4 text-salt" />
                  Share Shortcut guide
                </button>
              </div>

              {authError && (
                <p className="mt-4 text-xs text-terracotta font-medium">{authError}</p>
              )}

              <p className="mt-8 text-xs text-walnut">
                Smart groceries · Cook Mode timers · US / Metric scaler · Est. macros
              </p>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-3xl overflow-hidden border-2 border-ink shadow-[0_6px_0_0_rgba(36,30,26,0.12)] bg-linen">
                <img
                  src={COVER_ART_MAP.hero}
                  alt="Hand-drawn illustrated kitchen table with terracotta skillet, tomatoes, olive oil, lemons, garlic, and herbs"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover aspect-[16/9]"
                />
              </div>
            </div>
          </div>
        </main>

        <ShareSetupModal open={shareSetupOpen} onClose={() => setShareSetupOpen(false)} />
        <OfflineBanner />
      </div>
    );
  }

  // --- Checking Whitelist Access ---
  if (accessState === 'checking') {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-6">
        <p className="font-display text-xl text-walnut">Checking your invite…</p>
      </div>
    );
  }

  // --- Non-Whitelisted Account Gate ---
  if (accessState === 'denied') {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-6">
        <div className="w-full max-w-md sketch-card rounded-3xl p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-linen border-2 border-ink flex items-center justify-center">
            <Lock className="w-6 h-6 text-terracotta" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-ink">
              Invite-only kitchen
            </h1>
            <p className="text-sm text-walnut leading-relaxed mt-2">
              <strong className="text-ink">{user.email || 'This Google account'}</strong> isn&rsquo;t on the ChefRot whitelist yet. Ask the app owner to add your email, then check again.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              onClick={() => setAccessNonce((n) => n + 1)}
              className="sketch-btn-secondary flex-1 min-h-[46px] px-4 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Check again
            </button>
            <button
              onClick={handleSignOut}
              className="sketch-btn-primary flex-1 min-h-[46px] px-4 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Signed-In App Shell ---
  const uncheckedGroceries = groceryItems.filter((i) => !i.checked).length;

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      {/* Top Bar (3-zone contract on desktop, ultra-compact on mobile) */}
      <header className="sticky top-0 z-30 bg-cream/92 backdrop-blur-md border-b border-parchment pt-safe">
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            onClick={() => {
              setSelectedRecipeId(null);
              setTab('recipes');
            }}
            className="font-display text-2xl font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            ChefRot
          </button>

          {/* Zone 2: Concise single-line desktop nav */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-walnut">
            <button
              onClick={() => {
                setSelectedRecipeId(null);
                setTab('recipes');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-ink ${
                tab === 'recipes' && !selectedRecipe ? 'text-ink underline decoration-terracotta decoration-2 underline-offset-8' : ''
              }`}
            >
              Recipes
            </button>
            <button
              onClick={() => {
                setSelectedRecipeId(null);
                setTab('plan');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-ink ${
                tab === 'plan' ? 'text-ink underline decoration-terracotta decoration-2 underline-offset-8' : ''
              }`}
            >
              Meal Plan
            </button>
            <button
              onClick={() => {
                setSelectedRecipeId(null);
                setTab('groceries');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-ink ${
                tab === 'groceries' ? 'text-ink underline decoration-terracotta decoration-2 underline-offset-8' : ''
              }`}
            >
              Groceries{uncheckedGroceries > 0 ? ` (${uncheckedGroceries})` : ''}
            </button>
            <button
              onClick={() => setShareSetupOpen(true)}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-ink"
            >
              iPhone Setup
            </button>
            {isAdmin && (
              <button
                onClick={() => {
                  setSelectedRecipeId(null);
                  setAdminSection('whitelist');
                  setTab('admin');
                }}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-ink inline-flex items-center gap-1.5 ${
                  tab === 'admin' ? 'text-ink underline decoration-terracotta decoration-2 underline-offset-8' : ''
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-salt" />
                Admin
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action (desktop) or compact setup icon (mobile) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setEditingDraft(null);
                setImportOpen(true);
              }}
              className="hidden md:inline-flex sketch-btn-primary items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              Import Recipe
            </button>
            {isAdmin && (
              <button
                onClick={() => {
                  setSelectedRecipeId(null);
                  setAdminSection('reports');
                  setTab('admin');
                }}
                aria-label={
                  openReportsCount > 0
                    ? `${openReportsCount} open import ${openReportsCount === 1 ? 'report' : 'reports'}`
                    : 'Import reports'
                }
                title={
                  openReportsCount > 0
                    ? `${openReportsCount} new import ${openReportsCount === 1 ? 'report' : 'reports'}`
                    : 'Import reports'
                }
                className={`relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-linen transition-colors ${
                  openReportsCount > 0
                    ? 'text-terracotta'
                    : tab === 'admin' && adminSection === 'reports'
                    ? 'text-ink bg-linen'
                    : 'text-walnut hover:text-ink'
                }`}
              >
                <Bell className="w-4 h-4" />
                {openReportsCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-terracotta text-cream text-[10px] font-bold flex items-center justify-center leading-none border-2 border-cream tabular-nums">
                    {openReportsCount > 9 ? '9+' : openReportsCount}
                  </span>
                )}
              </button>
            )}
            {isAdmin && (
              <button
                onClick={() => {
                  setSelectedRecipeId(null);
                  setAdminSection('whitelist');
                  setTab('admin');
                }}
                aria-label="Admin whitelist settings"
                className={`md:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl hover:bg-linen ${
                  tab === 'admin' ? 'text-terracotta bg-linen' : 'text-salt'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => setShareSetupOpen(true)}
              aria-label="iPhone Home Screen & Share Setup"
              className="md:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl text-ink hover:bg-linen"
            >
              <Share className="w-4 h-4" />
            </button>
            <button
              onClick={handleSignOut}
              aria-label="Sign out"
              title={`Sign out (${user.email || 'account'})`}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-walnut hover:text-ink hover:bg-linen"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {selectedRecipe ? (
          <RecipeDetail
            recipe={selectedRecipe}
            collections={collections}
            unitSystem={unitSystem}
            onChangeUnitSystem={handleUnitChange}
            onBack={() => setSelectedRecipeId(null)}
            onToggleFavorite={toggleFavorite}
            onEdit={(r) => {
              setEditingDraft(recipeToDraft(r));
              setImportOpen(true);
            }}
            onDelete={deleteRecipe}
            onAddToGroceries={async (r, scale) => {
              await mergeRecipesIntoGroceries([{ recipe: r, scale }]);
            }}
            onAddToMealPlan={addMealPlanEntry}
          />
        ) : tab === 'plan' ? (
          <MealPlanView
            entries={mealPlan}
            recipes={recipes}
            onAddEntry={addMealPlanEntry}
            onRemoveEntry={removeMealPlanEntry}
            onOpenRecipe={(rid) => {
              setSelectedRecipeId(rid);
              setTab('recipes');
            }}
            onPushWeekToGroceries={async (weekEntries) => {
              const pairs = weekEntries
                .map((e) => {
                  const rec = recipes.find((r) => r.id === e.recipeId);
                  if (!rec) return null;
                  const scale = rec.baseServings > 0 ? e.servings / rec.baseServings : 1;
                  return { recipe: rec, scale };
                })
                .filter((x): x is { recipe: Recipe; scale: number } => Boolean(x));
              await mergeRecipesIntoGroceries(pairs);
            }}
          />
        ) : tab === 'groceries' ? (
          <GroceriesView
            items={groceryItems}
            unitSystem={unitSystem}
            onChangeUnitSystem={handleUnitChange}
            onToggleItem={handleToggleGrocery}
            onAddCustomItem={handleAddCustomGrocery}
            onDeleteItem={handleDeleteGrocery}
            onClearChecked={handleClearCheckedGroceries}
            onClearAll={handleClearAllGroceries}
          />
        ) : tab === 'admin' && isAdmin ? (
          <AdminPanel
            entries={allowedUsers}
            loading={loadingWhitelist}
            reports={importReports}
            loadingReports={loadingReports}
            initialSection={adminSection}
            onAddUser={handleAddAllowedUser}
            onRemoveUser={handleRemoveAllowedUser}
            onToggleReportStatus={handleToggleReportStatus}
            onDeleteReport={handleDeleteReport}
            onToast={showToast}
          />
        ) : (
          /* Cookbook Grid View */
          <div className="max-w-6xl mx-auto px-4 md:px-8 pt-5 pb-28 md:pb-16">
            {/* Heading & Search */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-5">
              <div>
                <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
                  Your Cookbook
                </h1>
                <p className="text-sm text-walnut mt-1 tabular-nums">
                  {recipes.length} {recipes.length === 1 ? 'recipe' : 'recipes'} saved · synced to your account
                </p>
              </div>

              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 text-walnut absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search dishes, ingredients, @handle…"
                  className="w-full rounded-2xl bg-white border-[1.5px] border-ink/18 pl-10 pr-9 py-2.5 text-sm text-ink placeholder:text-walnut/55 min-h-[44px]"
                />
                {searchQuery && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-walnut hover:text-ink p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Collection & Filter Bar */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 mb-4">
              <button
                onClick={() => {
                  setSelectedCollectionId('all');
                  setOnlyFavorites(false);
                }}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors min-h-[38px] whitespace-nowrap ${
                  selectedCollectionId === 'all' && !onlyFavorites
                    ? 'bg-ink text-cream border-ink'
                    : 'bg-white text-ink border-ink/15 hover:bg-linen'
                }`}
              >
                All recipes
              </button>
              <button
                onClick={() => setOnlyFavorites((f) => !f)}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors min-h-[38px] inline-flex items-center gap-1.5 whitespace-nowrap ${
                  onlyFavorites
                    ? 'bg-terracotta text-cream border-terracotta'
                    : 'bg-white text-ink border-ink/15 hover:bg-linen'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-current' : ''}`} />
                Favorites
              </button>
              {collections.map((c) => (
                <div key={c.id} className="shrink-0 inline-flex items-center group">
                  <button
                    onClick={() => setSelectedCollectionId(selectedCollectionId === c.id ? 'all' : c.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors min-h-[38px] whitespace-nowrap ${
                      selectedCollectionId === c.id
                        ? 'bg-salt text-cream border-salt'
                        : 'bg-white text-ink border-ink/15 hover:bg-linen'
                    }`}
                  >
                    {c.name}
                  </button>
                  {selectedCollectionId === c.id && (
                    <button
                      aria-label={`Delete collection ${c.name}`}
                      onClick={() => handleDeleteCollection(c)}
                      className="ml-1 p-1.5 text-walnut hover:text-terracotta"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button
                onClick={() => setNewCollectionOpen(true)}
                className="shrink-0 px-3 py-2 rounded-xl text-xs font-semibold text-salt hover:bg-salt-light min-h-[38px] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New folder
              </button>
            </div>

            {allTags.length > 0 && (
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar mb-5 text-xs">
                <button
                  onClick={() => setSelectedTag('all')}
                  className={`whitespace-nowrap shrink-0 font-medium ${
                    selectedTag === 'all' ? 'text-terracotta underline underline-offset-4' : 'text-walnut hover:text-ink'
                  }`}
                >
                  All tags
                </button>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                    className={`whitespace-nowrap shrink-0 font-medium ${
                      selectedTag === tag ? 'text-terracotta underline underline-offset-4' : 'text-walnut hover:text-ink'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}

            <WavyDivider className="mb-7" />

            {/* States: Loading / Empty / Grid */}
            {loadingLibrary ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="sketch-card rounded-3xl overflow-hidden animate-pulse">
                    <div className="aspect-[4/3] bg-linen" />
                    <div className="p-5 space-y-2.5">
                      <div className="h-5 bg-linen rounded-lg w-3/4" />
                      <div className="h-3.5 bg-linen rounded-lg w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recipes.length === 0 ? (
              <div className="sketch-card rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
                <div className="md:col-span-6">
                  <img
                    src={COVER_ART_MAP.hero}
                    alt="Illustrated kitchen table ready for your first recipe"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover min-h-[220px]"
                  />
                </div>
                <div className="md:col-span-6 p-8 flex flex-col justify-center">
                  <h2 className="text-2xl sm:text-3xl font-semibold text-ink mb-2">
                    Start your first page
                  </h2>
                  <p className="text-sm text-walnut leading-relaxed mb-6">
                    Paste an Instagram Reel caption, a food blog link, or scan on-screen text from a saved video right on your device. Or load 4 illustrated starter recipes to explore ChefRot right away.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      onClick={() => {
                        setEditingDraft(null);
                        setImportOpen(true);
                      }}
                      className="sketch-btn-primary px-5 py-3 rounded-2xl text-sm font-semibold min-h-[48px] inline-flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4" />
                      Import a Reel
                    </button>
                    <button
                      disabled={seeding}
                      onClick={handleLoadSamples}
                      className="sketch-btn-secondary px-5 py-3 rounded-2xl text-sm font-semibold min-h-[48px] disabled:opacity-60"
                    >
                      {seeding ? 'Loading…' : 'Load 4 sample recipes'}
                    </button>
                  </div>
                </div>
              </div>
            ) : filteredRecipes.length === 0 ? (
              <div className="sketch-card-warm rounded-3xl p-10 text-center">
                <p className="font-display text-xl text-ink mb-1">No matching recipes</p>
                <p className="text-sm text-walnut mb-4">
                  Try clearing your search or picking another collection.
                </p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCollectionId('all');
                    setSelectedTag('all');
                    setOnlyFavorites(false);
                  }}
                  className="sketch-btn-secondary px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px]"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredRecipes.map((recipe) => {
                  const totalMins = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);
                  return (
                    <article
                      key={recipe.id}
                      onClick={() => setSelectedRecipeId(recipe.id)}
                      className="sketch-card rounded-3xl overflow-hidden cursor-pointer group hover:-translate-y-0.5 transition-transform flex flex-col"
                    >
                      <div className="relative">
                        <RecipeCover
                          coverImageKey={recipe.coverImageKey}
                          title={recipe.title}
                          className="aspect-[4/3] w-full border-b border-parchment/70"
                        />
                        <button
                          aria-label={recipe.isFavorite ? 'Remove favorite' : 'Favorite recipe'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(recipe);
                          }}
                          className="absolute top-3 right-3 w-10 h-10 rounded-full bg-cream/92 border border-ink/15 flex items-center justify-center shadow-sm hover:scale-105 transition-transform"
                        >
                          <Heart
                            className={`w-4 h-4 ${
                              recipe.isFavorite ? 'fill-terracotta text-terracotta' : 'text-ink'
                            }`}
                          />
                        </button>
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-walnut font-medium mb-1 truncate">
                            {[
                              totalMins > 0 ? `${totalMins} min` : null,
                              `${recipe.baseServings} srv`,
                              recipe.nutrition?.calories ? `${recipe.nutrition.calories} kcal est.` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <h2 className="font-display text-xl font-semibold text-ink leading-snug group-hover:text-terracotta transition-colors">
                            {recipe.title}
                          </h2>
                        </div>
                        <p className="text-xs text-walnut truncate pt-1">
                          {recipe.creatorHandle
                            ? recipe.creatorHandle
                            : recipe.tags.slice(0, 2).join(' · ') || `${recipe.ingredients.length} ingredients`}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (thumb zone, compact height) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-cream/95 backdrop-blur-md border-t border-parchment pb-safe"
      >
        <div className="grid grid-cols-4 items-center h-16 px-1">
          <button
            onClick={() => {
              setSelectedRecipeId(null);
              setTab('recipes');
            }}
            className={`flex flex-col items-center justify-center min-h-[48px] ${
              tab === 'recipes' && !selectedRecipe ? 'text-terracotta' : 'text-walnut'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-1">Recipes</span>
          </button>
          <button
            onClick={() => {
              setEditingDraft(null);
              setImportOpen(true);
            }}
            className="flex flex-col items-center justify-center min-h-[48px] text-ink"
          >
            <span className="w-9 h-7 rounded-xl bg-terracotta text-cream flex items-center justify-center border border-ink">
              <Plus className="w-4 h-4" />
            </span>
            <span className="text-[10px] font-semibold mt-0.5">Import</span>
          </button>
          <button
            onClick={() => {
              setSelectedRecipeId(null);
              setTab('plan');
            }}
            className={`flex flex-col items-center justify-center min-h-[48px] ${
              tab === 'plan' ? 'text-terracotta' : 'text-walnut'
            }`}
          >
            <CalendarDays className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-1">Plan</span>
          </button>
          <button
            onClick={() => {
              setSelectedRecipeId(null);
              setTab('groceries');
            }}
            className={`relative flex flex-col items-center justify-center min-h-[48px] ${
              tab === 'groceries' ? 'text-terracotta' : 'text-walnut'
            }`}
          >
            <ShoppingBasket className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-1">
              Shop{uncheckedGroceries > 0 ? ` (${uncheckedGroceries})` : ''}
            </span>
          </button>
        </div>
      </nav>

      {/* Modals & Helpers */}
      <ImportModal
        open={importOpen}
        initialUrl={deepLinkUrl}
        initialCaption={deepLinkCaption}
        autoParse={deepLinkAutoParse}
        initialRecipeDraft={deepLinkRecipeDraft}
        pastePrompt={deepLinkPastePrompt}
        editingDraft={editingDraft}
        collections={collections}
        onClose={() => {
          setImportOpen(false);
          setEditingDraft(null);
          setDeepLinkUrl('');
          setDeepLinkCaption('');
          setDeepLinkAutoParse(false);
          setDeepLinkRecipeDraft(null);
          setDeepLinkPastePrompt(false);
        }}
        onSave={saveRecipe}
        onReportIssue={handleSubmitImportReport}
        onToast={showToast}
      />

      <ShareSetupModal open={shareSetupOpen} onClose={() => setShareSetupOpen(false)} />

      {/* New Collection modal */}
      {newCollectionOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-ink/45 p-0 md:p-4"
          onClick={() => setNewCollectionOpen(false)}
        >
          <form
            onSubmit={handleCreateCollection}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl md:rounded-3xl bg-cream border-2 border-ink p-6 space-y-4"
          >
            <h3 className="text-xl font-semibold text-ink">New collection</h3>
            <input
              autoFocus
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="e.g., Sunday Baking, Lunch Prep"
              className="w-full rounded-xl bg-white border-[1.5px] border-ink/20 px-4 py-2.5 text-sm min-h-[46px]"
            />
            <div className="flex items-center gap-2">
              {(['terracotta', 'salt', 'ochre', 'sage'] as AccentColor[]).map((color) => {
                const bg =
                  color === 'terracotta'
                    ? 'bg-terracotta'
                    : color === 'salt'
                    ? 'bg-salt'
                    : color === 'ochre'
                    ? 'bg-ochre'
                    : 'bg-sage';
                return (
                  <button
                    type="button"
                    key={color}
                    aria-label={color}
                    onClick={() => setNewColAccent(color)}
                    className={`w-9 h-9 rounded-full ${bg} border-2 ${
                      newColAccent === color ? 'border-ink scale-110' : 'border-transparent'
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setNewCollectionOpen(false)}
                className="sketch-btn-secondary flex-1 py-2.5 rounded-xl text-sm font-semibold min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="sketch-btn-primary flex-1 py-2.5 rounded-xl text-sm font-semibold min-h-[44px]"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Brief feedback toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-2xl bg-ink text-cream px-5 py-2.5 text-sm font-medium shadow-xl whitespace-nowrap max-w-[92vw] truncate"
        >
          {toast}
        </div>
      )}

      <OfflineBanner />
    </div>
  );
}
