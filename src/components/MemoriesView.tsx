import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, DUO_ASSETS, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile, formatMemoryDate, todayIsoDate } from '../lib/imageUtils';
import type { MemoryItem } from '../lib/types';
import { SafeImage } from './DuoIcons';

export function MemoriesView() {
  const { firebaseUser } = useAuth();
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');

  // Upload modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadImg, setUploadImg] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadDate, setUploadDate] = useState(todayIsoDate());
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Lightbox viewer & edit state
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [editDate, setEditDate] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    const q = query(collection(db, 'memories'), orderBy('memoryDate', 'desc'), limit(120));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMemories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryItem, 'id'>) })));
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'memories');
      }
    );
    return unsub;
  }, [firebaseUser]);

  const visibleMemories = filter === 'favorites' ? memories.filter((m) => m.favorite) : memories;
  const activeMemory = activeIdx !== null ? visibleMemories[activeIdx] ?? null : null;

  const handleFilePicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    try {
      const compressed = await compressImageFile(file, 1200, 390000, 0.8);
      setUploadImg(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not process this image.');
    }
  };

  const handleCreateMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !uploadImg || !uploadTitle.trim()) {
      setUploadError('Please choose a photo and give it a title.');
      return;
    }
    setUploadBusy(true);
    setUploadError('');
    const id = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await setDoc(doc(db, 'memories', id), {
        ownerId: firebaseUser.uid,
        title: uploadTitle.trim().slice(0, 80),
        caption: uploadCaption.trim().slice(0, 600),
        memoryDate: /^\d{4}-\d{2}-\d{2}$/.test(uploadDate) ? uploadDate : todayIsoDate(),
        favorite: false,
        imageData: uploadImg,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setUploadImg('');
      setUploadTitle('');
      setUploadCaption('');
      setUploadDate(todayIsoDate());
      setUploadOpen(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not save memory.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleToggleFavorite = async (mem: MemoryItem) => {
    try {
      await updateDoc(doc(db, 'memories', mem.id), {
        favorite: !mem.favorite,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `memories/${mem.id}`);
    }
  };

  const startEdit = (mem: MemoryItem) => {
    setEditTitle(mem.title);
    setEditCaption(mem.caption);
    setEditDate(mem.memoryDate);
    setEditing(true);
    setConfirmDelete(false);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeMemory || !editTitle.trim()) return;
    try {
      await updateDoc(doc(db, 'memories', activeMemory.id), {
        title: editTitle.trim().slice(0, 80),
        caption: editCaption.trim().slice(0, 600),
        memoryDate: /^\d{4}-\d{2}-\d{2}$/.test(editDate) ? editDate : activeMemory.memoryDate,
        favorite: activeMemory.favorite,
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `memories/${activeMemory.id}`);
    }
  };

  const handleDeleteMemory = async () => {
    if (!activeMemory) return;
    const id = activeMemory.id;
    setConfirmDelete(false);
    setActiveIdx(null);
    try {
      await deleteDoc(doc(db, 'memories', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `memories/${id}`);
    }
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden duo-scroll px-4 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] lg:pt-8 pb-6 sm:pb-8">
      <div className="max-w-6xl mx-auto pb-8 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-semibold text-[#2B1F23] dark:text-[#F8ECEF]">
              Our Memories
            </h1>
            <p className="mt-1 text-sm text-[#786269] dark:text-[#BBA4AC]">
              {memories.length} {memories.length === 1 ? 'moment' : 'moments'} saved privately for two
            </p>
          </div>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white px-5 py-2.5 text-sm font-medium shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add memory
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F6EBEE] dark:bg-[#241B1F]">
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setActiveIdx(null);
            }}
            className={`px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-white dark:bg-[#35262C] text-[#8F354E] dark:text-[#F5C5D2] shadow-xs'
                : 'text-[#786269] dark:text-[#BBA4AC]'
            }`}
          >
            All Memories
          </button>
          <button
            type="button"
            onClick={() => {
              setFilter('favorites');
              setActiveIdx(null);
            }}
            className={`px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filter === 'favorites'
                ? 'bg-white dark:bg-[#35262C] text-[#8F354E] dark:text-[#F5C5D2] shadow-xs'
                : 'text-[#786269] dark:text-[#BBA4AC]'
            }`}
          >
            Favorites
          </button>
        </div>

        {/* Gallery Grid */}
        {loading ? (
          <div className="py-16 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
            Opening your gallery…
          </div>
        ) : visibleMemories.length === 0 ? (
          <div className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] overflow-hidden grid grid-cols-1 md:grid-cols-2 items-stretch">
            <div className="aspect-[4/3] md:aspect-auto">
              <SafeImage
                src={DUO_ASSETS.memorySunset}
                alt="Two ceramic cups overlooking a soft blush sunset"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-8 sm:p-10 flex flex-col justify-center">
              <h2 className="font-display text-3xl font-semibold">
                {filter === 'favorites' ? 'No favorites yet' : 'Begin your shared album'}
              </h2>
              <p className="mt-2 text-sm text-[#786269] dark:text-[#BBA4AC] leading-relaxed">
                {filter === 'favorites'
                  ? 'Tap the heart on any saved photo to keep it in your favorites.'
                  : 'Upload your favorite snapshots, dates, and little notes together. Only you two can view them.'}
              </p>
              {filter === 'all' && (
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="mt-6 w-fit min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white px-6 py-2.5 text-sm font-medium cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  Upload first photo
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleMemories.map((mem, idx) => (
              <article
                key={mem.id}
                className="group rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] overflow-hidden transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="relative aspect-[4/3] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    className="w-full h-full block cursor-pointer"
                  >
                    <SafeImage
                      src={mem.imageData}
                      alt={mem.title}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite(mem)}
                    aria-label={mem.favorite ? 'Remove from favorites' : 'Save to favorites'}
                    className={`absolute top-3 right-3 w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer ${
                      mem.favorite
                        ? 'bg-[#9E3E58] text-white'
                        : 'bg-white/80 dark:bg-[#1E1619]/75 text-[#6D4753] dark:text-[#EAD0D8]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${mem.favorite ? 'fill-current' : ''}`} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveIdx(idx);
                    setEditing(false);
                    setConfirmDelete(false);
                  }}
                  className="w-full text-left p-4 cursor-pointer"
                >
                  <h3 className="font-display text-2xl font-semibold leading-snug truncate">
                    {mem.title}
                  </h3>
                  <p className="text-xs text-[#877077] dark:text-[#B59DA5] mt-0.5 tabular-nums">
                    {formatMemoryDate(mem.memoryDate)}
                  </p>
                  {mem.caption && (
                    <p className="mt-2 text-sm text-[#6E565E] dark:text-[#C5AEB5] line-clamp-2 leading-relaxed">
                      {mem.caption}
                    </p>
                  )}
                </button>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Upload Modal */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setUploadOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto duo-scroll rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#3A2B30] p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-3xl font-semibold">Add Memory</h2>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#FBEFF2] dark:hover:bg-[#312228] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateMemory(e)} className="space-y-4">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleFilePicked(e)}
              />
              {uploadImg ? (
                <div className="relative rounded-2xl overflow-hidden aspect-[4/3]">
                  <SafeImage src={uploadImg} alt="Selected memory preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="absolute bottom-3 right-3 rounded-full bg-white/90 dark:bg-[#20191C]/90 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    Change photo
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full aspect-[4/3] rounded-2xl border-2 border-dashed border-[#E6CCD4] dark:border-[#49333C] hover:border-[#B44D69] bg-[#FDF7F9] dark:bg-[#261D21] flex flex-col items-center justify-center gap-2 text-[#7E5461] dark:text-[#DEC2CA] transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-7 h-7" />
                  <span className="text-sm font-medium">Choose a photo</span>
                </button>
              )}

              <div>
                <label className="block text-xs font-medium text-[#786269] dark:text-[#BBA4AC] mb-1">Title</label>
                <input
                  type="text"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Evening tea on the terrace"
                  className="w-full h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#786269] dark:text-[#BBA4AC] mb-1">Date</label>
                <input
                  type="date"
                  value={uploadDate}
                  onChange={(e) => setUploadDate(e.target.value)}
                  className="w-full h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#786269] dark:text-[#BBA4AC] mb-1">Caption</label>
                <textarea
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  maxLength={600}
                  rows={3}
                  placeholder="Write a little note about this moment…"
                  className="w-full rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 py-3 text-sm focus:outline-none focus:border-[#B44D69] resize-none"
                />
              </div>

              {uploadError && <p className="text-xs text-[#9E2A3F] dark:text-[#F49EB0]">{uploadError}</p>}

              <button
                type="submit"
                disabled={uploadBusy}
                className="w-full min-h-[48px] rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
              >
                {uploadBusy ? 'Saving privately…' : 'Save memory'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox Viewer */}
      {activeMemory && activeIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveIdx(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[92dvh] overflow-y-auto duo-scroll rounded-3xl bg-white dark:bg-[#1E171A] border border-[#F0DCE2] dark:border-[#3A2B30] grid grid-cols-1 md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative md:col-span-7 bg-[#140F11] flex items-center justify-center min-h-[260px] rounded-t-3xl md:rounded-t-none md:rounded-l-3xl overflow-hidden">
              <SafeImage
                src={activeMemory.imageData}
                alt={activeMemory.title}
                className="w-full h-full max-h-[75vh] object-contain"
              />
              {visibleMemories.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIdx((activeIdx - 1 + visibleMemories.length) % visibleMemories.length);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    aria-label="Previous memory"
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIdx((activeIdx + 1) % visibleMemories.length);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    aria-label="Next memory"
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            <div className="md:col-span-5 p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <span className="text-xs text-[#877077] dark:text-[#B59DA5] tabular-nums">
                    {formatMemoryDate(activeMemory.memoryDate)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveIdx(null)}
                    aria-label="Close viewer"
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#FBEFF2] dark:hover:bg-[#312228] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {editing ? (
                  <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={80}
                      className="w-full h-10 rounded-xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-3 text-sm focus:outline-none focus:border-[#B44D69]"
                    />
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full h-10 rounded-xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-3 text-sm focus:outline-none focus:border-[#B44D69]"
                    />
                    <textarea
                      value={editCaption}
                      onChange={(e) => setEditCaption(e.target.value)}
                      maxLength={600}
                      rows={4}
                      className="w-full rounded-xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-3 py-2 text-sm focus:outline-none focus:border-[#B44D69] resize-none"
                    />
                    <div className="flex gap-2">
                      <button type="submit" className="rounded-full bg-[#9E3E58] text-white px-5 py-2 text-xs font-medium cursor-pointer">
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="rounded-full px-4 py-2 text-xs text-[#786269] dark:text-[#B9A3AA] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <h2 className="font-display text-3xl font-semibold leading-snug">
                      {activeMemory.title}
                    </h2>
                    {activeMemory.caption ? (
                      <p className="mt-3 text-sm text-[#6E565E] dark:text-[#C5AEB5] leading-relaxed whitespace-pre-wrap">
                        {activeMemory.caption}
                      </p>
                    ) : (
                      <p className="mt-3 text-xs italic text-[#9A828A]">No caption added yet.</p>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-3 pt-4 border-t border-[#F0E1E6] dark:border-[#33262B]">
                {confirmDelete ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#9E2A3F] dark:text-[#F49EB0] font-medium">
                      Delete this memory permanently?
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory()}
                        className="rounded-full bg-[#A12E48] text-white px-3.5 py-1.5 font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1.5 text-[#786269] dark:text-[#B9A3AA] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(activeMemory)}
                      className={`flex-1 min-h-[42px] rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        activeMemory.favorite
                          ? 'bg-[#9E3E58] text-white'
                          : 'bg-[#FBEFF2] dark:bg-[#2F2127] text-[#8F354E] dark:text-[#F0AEC0]'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${activeMemory.favorite ? 'fill-current' : ''}`} />
                      {activeMemory.favorite ? 'Favorited' : 'Favorite'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(activeMemory)}
                      aria-label="Edit memory"
                      className="w-11 h-11 rounded-full bg-[#FAF3F5] dark:bg-[#2B2024] text-[#6D4753] dark:text-[#DEC2CA] flex items-center justify-center cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      aria-label="Delete memory"
                      className="w-11 h-11 rounded-full bg-[#FCECEE] dark:bg-[#3A2128] text-[#9E2A3F] dark:text-[#F49EB0] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
