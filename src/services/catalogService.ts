import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { SEED_CATALOG, SEED_EPISODES } from '../data/seedCatalog';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  FIELD_LIMITS,
  ID_PATTERN,
  isUnsupportedEmbedUrl,
  sanitizeId,
  type CatalogItem,
  type Episode,
  type PlaybackProgress,
  type WatchlistEntry,
} from '../types/media';

const GUEST_WATCHLIST_KEY = 'loritos_films_watchlist_v1';
const GUEST_PROGRESS_KEY = 'loritos_films_progress_v1';

function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof (value as Timestamp)?.toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  return 0;
}

function cleanUrl(val: string | undefined, maxLen: number): string {
  const trimmed = (val || '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('/assets/')) return trimmed;
  return '';
}

function cleanImageUrl(val: string | undefined): string {
  const trimmed = (val || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= FIELD_LIMITS.url && (trimmed.startsWith('https://') || trimmed.startsWith('/assets/'))) {
    return trimmed;
  }
  if (
    trimmed.length <= FIELD_LIMITS.imageUrl &&
    (trimmed.startsWith('data:image/jpeg;base64,') ||
      trimmed.startsWith('data:image/png;base64,') ||
      trimmed.startsWith('data:image/webp;base64,'))
  ) {
    return trimmed;
  }
  return '';
}

function cleanSubtitles(list?: CatalogItem['subtitles']): Array<{ lang: string; label: string; url: string }> {
  if (!Array.isArray(list)) return [];
  return list
    .map((s) => ({
      lang: (s.lang || '').trim().slice(0, 20),
      label: (s.label || '').trim().slice(0, 40),
      url: (s.url || '').trim().slice(0, FIELD_LIMITS.streamUrl),
    }))
    .filter((s) => s.lang && s.label && (s.url.startsWith('https://') || s.url.startsWith('/assets/')))
    .slice(0, 12);
}

function cleanAudioTracks(
  list?: CatalogItem['audioTracks']
): Array<{ lang: string; label: string; streamUrl: string; streamType: 'mp4' | 'hls' }> {
  if (!Array.isArray(list)) return [];
  return list
    .map((a) => ({
      lang: (a.lang || '').trim().slice(0, 20),
      label: (a.label || '').trim().slice(0, 60),
      streamUrl: (a.streamUrl || '').trim().slice(0, FIELD_LIMITS.streamUrl),
      streamType: (a.streamType === 'hls' ? 'hls' : 'mp4') as 'mp4' | 'hls',
    }))
    .filter((a) => a.lang && a.label && a.streamUrl.startsWith('https://'))
    .slice(0, 10);
}

function prepareCatalogPayload(
  item: CatalogItem,
  userId: string,
  isCreate: boolean
): Record<string, unknown> {
  const safeId = ID_PATTERN.test(item.id) ? item.id.slice(0, FIELD_LIMITS.id) : sanitizeId(item.id);
  const safeStreamType = item.streamType;
  const safeStreamUrl =
    safeStreamType === 'none'
      ? ''
      : (item.streamUrl || '').trim().slice(0, FIELD_LIMITS.streamUrl);

  if (safeStreamType !== 'none' && (!safeStreamUrl.startsWith('https://') || isUnsupportedEmbedUrl(safeStreamUrl))) {
    throw new Error('A URL de reprodução deve ser um link direto https:// (.mp4 ou .m3u8).');
  }

  const genres = item.genres
    .map((g) => g.trim().slice(0, FIELD_LIMITS.genre))
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.maxGenres);
  if (genres.length === 0) {
    throw new Error('Informe ao menos 1 gênero.');
  }

  const cast = (item.cast || [])
    .map((c) => c.trim().slice(0, FIELD_LIMITS.castMember))
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.maxCast);

  const payload: Record<string, unknown> = {
    title: item.title.trim().slice(0, FIELD_LIMITS.title),
    originalTitle: (item.originalTitle || '').trim().slice(0, FIELD_LIMITS.originalTitle),
    type: item.type,
    origin: item.origin,
    synopsis: item.synopsis.trim().slice(0, FIELD_LIMITS.synopsis),
    genres,
    year: Math.min(2100, Math.max(1895, Math.round(Number(item.year) || 2024))),
    rating: Math.min(10, Math.max(0, Number(Number(item.rating || 0).toFixed(1)))),
    ageRating: (item.ageRating || 'L').trim().slice(0, FIELD_LIMITS.ageRating),
    language: (item.language || 'Português').trim().slice(0, FIELD_LIMITS.language),
    durationLabel: (item.durationLabel || 'N/A').trim().slice(0, FIELD_LIMITS.durationLabel),
    durationSeconds: Math.min(86400, Math.max(0, Math.round(Number(item.durationSeconds) || 0))),
    posterUrl: cleanImageUrl(item.posterUrl),
    backdropUrl: cleanImageUrl(item.backdropUrl),
    director: (item.director || '').trim().slice(0, FIELD_LIMITS.director),
    cast,
    licenseType: item.licenseType,
    sourceLabel: (item.sourceLabel || item.licenseType).trim().slice(0, FIELD_LIMITS.sourceLabel),
    streamUrl: safeStreamUrl,
    streamType: safeStreamType,
    featured: Boolean(item.featured),
    topRank: Math.min(100, Math.max(0, Math.round(Number(item.topRank) || 0))),
    active: Boolean(item.active),
    subtitles: cleanSubtitles(item.subtitles),
    audioTracks: cleanAudioTracks(item.audioTracks),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    payload.id = safeId;
    payload.createdBy = userId;
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

function prepareEpisodePayload(ep: Episode, mediaId: string, isCreate: boolean): Record<string, unknown> {
  const safeId = ID_PATTERN.test(ep.id) ? ep.id.slice(0, FIELD_LIMITS.id) : sanitizeId(ep.id);
  const safeStreamUrl =
    ep.streamType === 'none' ? '' : (ep.streamUrl || '').trim().slice(0, FIELD_LIMITS.streamUrl);

  if (ep.streamType !== 'none' && (!safeStreamUrl.startsWith('https://') || isUnsupportedEmbedUrl(safeStreamUrl))) {
    throw new Error('A URL do episódio deve ser um link direto https:// (.mp4 ou .m3u8).');
  }

  const payload: Record<string, unknown> = {
    season: Math.min(50, Math.max(1, Math.round(Number(ep.season) || 1))),
    episodeNumber: Math.min(500, Math.max(1, Math.round(Number(ep.episodeNumber) || 1))),
    title: ep.title.trim().slice(0, FIELD_LIMITS.title),
    synopsis: (ep.synopsis || '').trim().slice(0, FIELD_LIMITS.episodeSynopsis),
    durationLabel: (ep.durationLabel || 'N/A').trim().slice(0, FIELD_LIMITS.durationLabel),
    durationSeconds: Math.min(86400, Math.max(0, Math.round(Number(ep.durationSeconds) || 0))),
    thumbnailUrl: cleanImageUrl(ep.thumbnailUrl),
    streamUrl: safeStreamUrl,
    streamType: ep.streamType,
    subtitles: cleanSubtitles(ep.subtitles),
    audioTracks: cleanAudioTracks(ep.audioTracks),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    payload.id = safeId;
    payload.mediaId = mediaId;
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

/**
 * Carrega o catálogo combinando Firestore (fonte principal persistida) com a
 * coleção oficial aberta embutida. Itens do Firestore sobrescrevem o seed pelo ID
 * (incluindo active: false quando um administrador desativa o título).
 */
export async function fetchCatalog(isAdmin: boolean): Promise<{
  items: CatalogItem[];
  firestoreIds: Set<string>;
}> {
  const path = 'catalog';
  const firestoreIds = new Set<string>();
  const merged = new Map<string, CatalogItem>();

  for (const item of SEED_CATALOG) {
    merged.set(item.id, item);
  }

  try {
    const q = isAdmin
      ? query(collection(db, path), limit(150))
      : query(collection(db, path), where('active', '==', true), limit(150));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as CatalogItem;
      firestoreIds.add(d.id);
      merged.set(d.id, { ...data, id: d.id, _originStore: 'firestore' });
    }
  } catch (error) {
    // Allow graceful browsing of built-in open catalog while logging structured error
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const items = Array.from(merged.values()).filter((item) => (isAdmin ? true : item.active));
  items.sort((a, b) => {
    if (a.topRank > 0 && b.topRank > 0) return a.topRank - b.topRank;
    if (a.topRank > 0) return -1;
    if (b.topRank > 0) return 1;
    return b.year - a.year;
  });

  return { items, firestoreIds };
}

export async function saveCatalogItem(
  item: CatalogItem,
  userId: string,
  existsInFirestore: boolean
): Promise<CatalogItem> {
  const safeId = ID_PATTERN.test(item.id) ? item.id.slice(0, FIELD_LIMITS.id) : sanitizeId(item.id);
  const path = `catalog/${safeId}`;
  try {
    if (existsInFirestore) {
      const payload = prepareCatalogPayload({ ...item, id: safeId }, userId, false);
      await updateDoc(doc(db, 'catalog', safeId), payload);
    } else {
      const payload = prepareCatalogPayload({ ...item, id: safeId }, userId, true);
      await setDoc(doc(db, 'catalog', safeId), payload);
    }
    return { ...item, id: safeId, _originStore: 'firestore' };
  } catch (error) {
    handleFirestoreError(error, existsInFirestore ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleCatalogItemActive(
  item: CatalogItem,
  nextActive: boolean,
  userId: string,
  existsInFirestore: boolean
): Promise<void> {
  const path = `catalog/${item.id}`;
  try {
    if (existsInFirestore) {
      await updateDoc(doc(db, 'catalog', item.id), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      const payload = prepareCatalogPayload({ ...item, active: nextActive }, userId, true);
      await setDoc(doc(db, 'catalog', item.id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCatalogItem(mediaId: string): Promise<void> {
  const path = `catalog/${mediaId}`;
  try {
    // Delete episodes first to avoid orphaned subcollection documents
    const epSnap = await getDocs(query(collection(db, `catalog/${mediaId}/episodes`), limit(100)));
    if (!epSnap.empty) {
      const batch = writeBatch(db);
      epSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'catalog', mediaId));
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'catalog', mediaId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchEpisodes(
  mediaId: string,
  parentInFirestore: boolean
): Promise<Episode[]> {
  const seedList = SEED_EPISODES[mediaId] || [];
  if (!parentInFirestore) {
    return [...seedList].sort((a, b) => a.season - b.season || a.episodeNumber - b.episodeNumber);
  }
  const path = `catalog/${mediaId}/episodes`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('season', 'asc'), limit(100))
    );
    const list: Episode[] = snap.docs.map((d) => ({
      ...(d.data() as Episode),
      id: d.id,
      _originStore: 'firestore',
    }));
    if (list.length === 0 && seedList.length > 0) {
      return [...seedList];
    }
    return list.sort((a, b) => a.season - b.season || a.episodeNumber - b.episodeNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveEpisode(
  mediaId: string,
  episode: Episode,
  existsInFirestore: boolean
): Promise<Episode> {
  const safeId = ID_PATTERN.test(episode.id)
    ? episode.id.slice(0, FIELD_LIMITS.id)
    : sanitizeId(`${mediaId}-s${episode.season}e${episode.episodeNumber}`);
  const path = `catalog/${mediaId}/episodes/${safeId}`;
  try {
    if (existsInFirestore) {
      const payload = prepareEpisodePayload({ ...episode, id: safeId }, mediaId, false);
      await updateDoc(doc(db, `catalog/${mediaId}/episodes`, safeId), payload);
    } else {
      const payload = prepareEpisodePayload({ ...episode, id: safeId }, mediaId, true);
      await setDoc(doc(db, `catalog/${mediaId}/episodes`, safeId), payload);
    }
    return { ...episode, id: safeId, mediaId, _originStore: 'firestore' };
  } catch (error) {
    handleFirestoreError(error, existsInFirestore ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteEpisode(mediaId: string, episodeId: string): Promise<void> {
  const path = `catalog/${mediaId}/episodes/${episodeId}`;
  try {
    await deleteDoc(doc(db, `catalog/${mediaId}/episodes`, episodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Sincronização idempotente disparada explicitamente pelo administrador:
 * grava no Firestore os títulos oficiais ainda não existentes, PRESERVANDO
 * integralmente todos os títulos já cadastrados ou alterados.
 */
export async function syncOfficialSeedToFirestore(
  userId: string,
  existingIds: Set<string>
): Promise<{ addedTitles: number; addedEpisodes: number }> {
  const batch = writeBatch(db);
  let addedTitles = 0;
  let addedEpisodes = 0;

  for (const item of SEED_CATALOG) {
    if (!existingIds.has(item.id)) {
      const payload = prepareCatalogPayload(item, userId, true);
      batch.set(doc(db, 'catalog', item.id), payload);
      addedTitles++;
    }
  }

  for (const [mediaId, episodes] of Object.entries(SEED_EPISODES)) {
    if (!existingIds.has(mediaId)) {
      for (const ep of episodes) {
        const epPayload = prepareEpisodePayload(ep, mediaId, true);
        batch.set(doc(db, `catalog/${mediaId}/episodes`, ep.id), epPayload);
        addedEpisodes++;
      }
    }
  }

  if (addedTitles === 0 && addedEpisodes === 0) {
    return { addedTitles: 0, addedEpisodes: 0 };
  }

  try {
    await batch.commit();
    return { addedTitles, addedEpisodes };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'catalog');
  }
}

// --- Watchlist (Firestore quando logado, localStorage para convidados) ---
export async function fetchWatchlist(uid: string | null): Promise<WatchlistEntry[]> {
  if (!uid) {
    try {
      const raw = localStorage.getItem(GUEST_WATCHLIST_KEY);
      return raw ? (JSON.parse(raw) as WatchlistEntry[]) : [];
    } catch {
      return [];
    }
  }
  const path = `users/${uid}/watchlist`;
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WatchlistEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleWatchlistItem(
  uid: string | null,
  item: CatalogItem,
  currentlySaved: boolean
): Promise<WatchlistEntry[]> {
  if (!uid) {
    const current = await fetchWatchlist(null);
    const next = currentlySaved
      ? current.filter((w) => w.mediaId !== item.id)
      : [
          {
            mediaId: item.id,
            userId: 'guest',
            title: item.title,
            posterUrl: item.posterUrl,
            type: item.type,
            addedAt: Date.now(),
          },
          ...current,
        ];
    try {
      localStorage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    return next;
  }

  const path = `users/${uid}/watchlist/${item.id}`;
  try {
    if (currentlySaved) {
      await deleteDoc(doc(db, `users/${uid}/watchlist`, item.id));
    } else {
      await setDoc(doc(db, `users/${uid}/watchlist`, item.id), {
        mediaId: item.id,
        userId: uid,
        title: item.title.slice(0, FIELD_LIMITS.title),
        posterUrl: cleanImageUrl(item.posterUrl),
        type: item.type,
        addedAt: serverTimestamp(),
      });
    }
    return fetchWatchlist(uid);
  } catch (error) {
    handleFirestoreError(error, currentlySaved ? OperationType.DELETE : OperationType.CREATE, path);
  }
}

// --- Playback Progress (Resume Playback / Continuar Assistindo) ---
export async function fetchPlaybackProgress(uid: string | null): Promise<PlaybackProgress[]> {
  if (!uid) {
    try {
      const raw = localStorage.getItem(GUEST_PROGRESS_KEY);
      const list = raw ? (JSON.parse(raw) as PlaybackProgress[]) : [];
      return list.sort((a, b) => (b._updatedMs || 0) - (a._updatedMs || 0));
    } catch {
      return [];
    }
  }
  const path = `users/${uid}/progress`;
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as PlaybackProgress;
        return { ...data, id: d.id, _updatedMs: toMs(data.updatedAt) };
      })
      .sort((a, b) => (b._updatedMs || 0) - (a._updatedMs || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePlaybackProgress(
  uid: string | null,
  entry: Omit<PlaybackProgress, 'userId' | 'updatedAt' | '_updatedMs'>,
  existsInFirestore?: boolean
): Promise<void> {
  const progressId = ID_PATTERN.test(entry.id)
    ? entry.id.slice(0, FIELD_LIMITS.id)
    : sanitizeId(entry.id);
  const safePosition = Math.min(86400, Math.max(0, Math.round(entry.positionSeconds)));
  const safeDuration = Math.min(86400, Math.max(0, Math.round(entry.durationSeconds)));

  if (!uid) {
    const current = await fetchPlaybackProgress(null);
    const updated: PlaybackProgress = {
      ...entry,
      id: progressId,
      userId: 'guest',
      positionSeconds: safePosition,
      durationSeconds: safeDuration,
      _updatedMs: Date.now(),
    };
    const next = [updated, ...current.filter((p) => p.id !== progressId)].slice(0, 20);
    try {
      localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    return;
  }

  const path = `users/${uid}/progress/${progressId}`;
  const commonFields: Record<string, unknown> = {
    title: entry.title.slice(0, FIELD_LIMITS.title),
    backdropUrl: cleanImageUrl(entry.backdropUrl),
    positionSeconds: safePosition,
    durationSeconds: safeDuration,
    updatedAt: serverTimestamp(),
  };
  if (entry.episodeId) commonFields.episodeId = entry.episodeId.slice(0, FIELD_LIMITS.id);
  if (typeof entry.season === 'number') commonFields.season = Math.min(50, Math.max(0, entry.season));
  if (typeof entry.episodeNumber === 'number')
    commonFields.episodeNumber = Math.min(500, Math.max(0, entry.episodeNumber));
  if (entry.episodeTitle) commonFields.episodeTitle = entry.episodeTitle.slice(0, FIELD_LIMITS.title);

  try {
    if (existsInFirestore) {
      await updateDoc(doc(db, `users/${uid}/progress`, progressId), commonFields);
    } else {
      await setDoc(doc(db, `users/${uid}/progress`, progressId), {
        id: progressId,
        userId: uid,
        mediaId: entry.mediaId,
        ...commonFields,
      });
    }
  } catch {
    // Fallback upsert if doc state changed concurrently
    try {
      await setDoc(doc(db, `users/${uid}/progress`, progressId), {
        id: progressId,
        userId: uid,
        mediaId: entry.mediaId,
        ...commonFields,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export async function removePlaybackProgress(uid: string | null, progressId: string): Promise<void> {
  if (!uid) {
    const current = await fetchPlaybackProgress(null);
    const next = current.filter((p) => p.id !== progressId);
    try {
      localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    return;
  }
  const path = `users/${uid}/progress/${progressId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/progress`, progressId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
