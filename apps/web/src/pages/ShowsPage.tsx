import React, { useEffect, useState } from 'react';
import { Layers, Palette, Plus, Save, SlidersHorizontal, Trash2, Tv, Upload, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface ShowItem {
  id: string;
  parent_show_id: string | null;
  show_type: 'parent_brand' | 'edition' | 'show';
  title: string;
  short_name: string;
  format: string;
  description: string;
  logo_path: string | null;
  brand_color: string;
  target_runtime_mins: number;
  clipping_strategy: {
    defaultFraming?: string;
    promptHint?: string;
  };
  seasons: Array<{ id: string; season_number: number; title: string; episodeCount: number; publishedCount: number; completionPct: number }>;
  episodeCount: number;
  completionPct: number;
}

interface Props {
  user: AuthUser;
  onNavigate: (next: RouteState) => void;
}

const COLOR_SWATCHES = ['#38BDF8', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6', '#3B82F6', '#14B8A6'];

export function ShowsPage({ user, onNavigate }: Props) {
  const [shows, setShows] = useState<ShowItem[]>([]);
  const [editingShow, setEditingShow] = useState<ShowItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createLogoFile, setCreateLogoFile] = useState<File | null>(null);
  const [createLogoPreview, setCreateLogoPreview] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [form, setForm] = useState({
    title: '',
    short_name: '',
    show_type: 'show' as 'show' | 'edition' | 'parent_brand',
    parent_show_id: '',
    format: '',
    brand_color: '#38BDF8',
    defaultFraming: 'auto',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canManage = hasRole(user, ['admin', 'producer']);

  async function load() {
    const res = await api<{ shows: ShowItem[] }>('/api/shows');
    setShows(res.shows);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const created = await api<{ id: string }>('/api/shows', {
        method: 'POST',
        body: {
          title: form.title.trim(),
          short_name: form.short_name.trim().toUpperCase(),
          show_type: form.show_type,
          parent_show_id: form.show_type === 'edition' ? form.parent_show_id || null : null,
          format: form.format.trim(),
          brand_color: form.brand_color,
          clipping_strategy: {
            defaultFraming: form.defaultFraming,
          },
        },
      });
      if (createLogoFile && created.id) {
        const fd = new FormData();
        fd.append('file', createLogoFile);
        await api(`/api/shows/${created.id}/logo`, { method: 'POST', body: fd, isFormData: true });
      }
      playTone('success');
      setShowCreate(false);
      setCreateLogoFile(null);
      setCreateLogoPreview(null);
      setForm({ title: '', short_name: '', show_type: 'show', parent_show_id: '', format: '', brand_color: '#38BDF8', defaultFraming: 'auto' });
      setMsg(`Created "${form.title.trim()}"`);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not create show');
    }
  }

  async function handleSaveCustomizations(e: React.FormEvent) {
    e.preventDefault();
    if (!editingShow) return;
    setErr('');
    try {
      await api(`/api/shows/${editingShow.id}`, {
        method: 'PATCH',
        body: {
          title: editingShow.title.trim(),
          short_name: editingShow.short_name.trim().toUpperCase(),
          format: editingShow.format,
          description: editingShow.description,
          brand_color: editingShow.brand_color,
          logo_path: editingShow.logo_path,
          clipping_strategy: editingShow.clipping_strategy,
        },
      });
      playTone('success');
      setMsg(`Saved changes to ${editingShow.title}`);
      setEditingShow(null);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not save changes');
    }
  }

  async function handleEditLogoUpload(file: File) {
    if (!editingShow) return;
    setUploadingLogo(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ logo_path: string }>(`/api/shows/${editingShow.id}/logo`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setEditingShow({ ...editingShow, logo_path: res.logo_path });
      playTone('success');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleDeleteShow() {
    if (!editingShow) return;
    if (!window.confirm(`Delete "${editingShow.title}"? Original NAS files are never deleted.`)) return;
    setErr('');
    try {
      await api(`/api/shows/${editingShow.id}`, { method: 'DELETE' });
      playTone('tick');
      setMsg(`Deleted "${editingShow.title}"`);
      setEditingShow(null);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not delete show');
    }
  }

  const parentBrands = shows.filter((s) => s.show_type === 'parent_brand');
  const standaloneShows = shows.filter((s) => s.show_type === 'show');
  const editionsFor = (parentId: string) => shows.filter((s) => s.parent_show_id === parentId);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Shows</h1>
          <p className="text-xs text-slate-400 mt-0.5">Manage your Bang On shows, editions, custom logos, and episodes</p>
        </div>
        {canManage && (
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Show
          </button>
        )}
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="cursor-pointer p-0.5"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="cursor-pointer p-0.5"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Parent Brands with Nested Editions (Correct Me If I'm Wrong -> Sports / Internet / Music) */}
      {parentBrands.map((brand) => (
        <div key={brand.id} className="hud-card p-5 border-t-2" style={{ borderTopColor: brand.brand_color }}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[#080C15] border border-white/[0.07]">
                <Layers className="w-5 h-5 text-sky-400" />
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-sky-400">Parent Brand</div>
                <h2 className="font-display text-lg font-bold text-white">{brand.title}</h2>
                <p className="text-xs text-slate-400">{brand.description}</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-xs font-mono-tc text-slate-300">
              {editionsFor(brand.id).length} Editions
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {editionsFor(brand.id).map((ed) => (
              <ShowCard
                key={ed.id}
                show={ed}
                canManage={canManage}
                onCustomize={() => setEditingShow(ed)}
                onOpenEpisodes={() => onNavigate({ page: 'episodes', showId: ed.id })}
              />
            ))}
          </div>
        </div>
      ))}

      {/* Standalone Shows */}
      <div>
        <h2 className="font-display text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
          <Tv className="w-4 h-4 text-emerald-400" /> Standalone Shows
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {standaloneShows.map((s) => (
            <ShowCard
              key={s.id}
              show={s}
              canManage={canManage}
              onCustomize={() => setEditingShow(s)}
              onOpenEpisodes={() => onNavigate({ page: 'episodes', showId: s.id })}
            />
          ))}
        </div>
      </div>

      {/* Create New Show Modal (Clean, Customizable, Zero Arbitrary Clip Quotas!) */}
      {showCreate && canManage && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Create New Show</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-slate-400 mb-1">Show Name</label>
                <input
                  required
                  placeholder="e.g. AskLibz Show"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Short Code</label>
                <input
                  required
                  maxLength={12}
                  placeholder="e.g. ASK"
                  value={form.short_name}
                  onChange={(e) => setForm({ ...form, short_name: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 font-mono-tc focus:outline-none focus:border-sky-400/60"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Show Type</label>
                <Select
                  value={form.show_type}
                  onChange={(val) => setForm({ ...form, show_type: val as 'show' | 'edition' | 'parent_brand' })}
                  className="w-full"
                  options={[
                    { value: 'show', label: 'Standalone Show' },
                    { value: 'edition', label: 'Edition of Parent Brand' },
                    { value: 'parent_brand', label: 'Parent Brand' },
                  ]}
                />
              </div>
              {form.show_type === 'edition' ? (
                <div>
                  <label className="block text-slate-400 mb-1">Parent Brand</label>
                  <Select
                    value={form.parent_show_id}
                    onChange={(val) => setForm({ ...form, parent_show_id: val })}
                    className="w-full"
                    placeholder="Select parent..."
                    options={parentBrands.map((p) => ({ value: p.id, label: p.title }))}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-slate-400 mb-1">Default Clip Framing</label>
                  <Select
                    value={form.defaultFraming}
                    onChange={(val) => setForm({ ...form, defaultFraming: val })}
                    className="w-full"
                    options={[
                      { value: 'auto', label: 'Auto Face Track (Recommended)' },
                      { value: 'active_speaker', label: 'Single Speaker 9:16' },
                      { value: 'split_2up', label: '2-Presenter Split' },
                      { value: 'panel_safe', label: 'Group Panel Safe' },
                    ]}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Format / Description</label>
              <input
                placeholder="e.g. Solo exploration & unfiltered commentary"
                value={form.format}
                onChange={(e) => setForm({ ...form, format: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60"
              />
            </div>

            {/* Logo Upload on Creation */}
            <div>
              <label className="block text-slate-400 mb-1.5">Show Logo <span className="text-slate-600">(optional)</span></label>
              <div className="flex items-center gap-3">
                {createLogoPreview && (
                  <img src={createLogoPreview} alt="Logo preview" className="h-11 w-16 object-contain rounded-lg bg-[#080C15] p-1 border border-white/10" />
                )}
                <label className="px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 border border-white/10 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  {createLogoFile ? createLogoFile.name : 'Upload PNG / JPG Logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setCreateLogoFile(f);
                      setCreateLogoPreview(f ? URL.createObjectURL(f) : null);
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Brand Color Swatches */}
            <div>
              <label className="block text-slate-400 mb-1.5 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5" /> Brand Accent Color
              </label>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, brand_color: c })}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer transition ${
                      form.brand_color === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={form.brand_color}
                  onChange={(e) => setForm({ ...form, brand_color: e.target.value })}
                  className="h-7 w-9 rounded bg-transparent cursor-pointer ml-1"
                  title="Custom color"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold cursor-pointer">
                Create Show
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customize Show Modal (Name, Code, Logo Upload, Description, Brand Color, Framing, Delete) */}
      {editingShow && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomizations}
            className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs"
            style={{ borderTopColor: editingShow.brand_color, borderTopWidth: '3px' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Customize Show</h3>
              <button type="button" onClick={() => setEditingShow(null)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Logo Uploader */}
            <div className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-12 w-20 rounded-lg bg-[#080C15] border border-white/10 flex items-center justify-center p-1.5 overflow-hidden">
                  {editingShow.logo_path ? (
                    <img src={editingShow.logo_path} alt={editingShow.title} className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-500">No Logo</span>
                  )}
                </div>
                <div>
                  <div className="font-medium text-white">Show Logo</div>
                  <div className="text-[11px] text-slate-400">PNG, JPG, WebP or SVG</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-medium cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" /> {uploadingLogo ? 'Uploading...' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingLogo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleEditLogoUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {editingShow.logo_path && (
                  <button
                    type="button"
                    onClick={() => setEditingShow({ ...editingShow, logo_path: null })}
                    className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                    title="Remove logo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-slate-400 mb-1">Show Name</label>
                <input
                  required
                  value={editingShow.title}
                  onChange={(e) => setEditingShow({ ...editingShow, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Short Code</label>
                <input
                  required
                  maxLength={12}
                  value={editingShow.short_name}
                  onChange={(e) => setEditingShow({ ...editingShow, short_name: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 font-mono-tc focus:outline-none focus:border-sky-400/60"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Format / Description</label>
              <textarea
                rows={2}
                value={editingShow.format || editingShow.description || ''}
                onChange={(e) => setEditingShow({ ...editingShow, format: e.target.value, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1.5">Brand Color</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditingShow({ ...editingShow, brand_color: c })}
                      className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                        editingShow.brand_color === c ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={editingShow.brand_color}
                    onChange={(e) => setEditingShow({ ...editingShow, brand_color: e.target.value })}
                    className="h-6 w-8 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Default Clip Framing</label>
                <Select
                  value={editingShow.clipping_strategy.defaultFraming || 'auto'}
                  onChange={(val) =>
                    setEditingShow({
                      ...editingShow,
                      clipping_strategy: { ...editingShow.clipping_strategy, defaultFraming: val },
                    })
                  }
                  className="w-full"
                  options={[
                    { value: 'auto', label: 'Auto Face Track' },
                    { value: 'active_speaker', label: 'Single Speaker 9:16' },
                    { value: 'split_2up', label: '2-Presenter Split' },
                    { value: 'panel_safe', label: 'Group Panel Safe' },
                  ]}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={handleDeleteShow}
                className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Show
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditingShow(null)} className="px-3.5 py-2 rounded-lg bg-white/[0.06] text-slate-300 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold flex items-center gap-1.5 cursor-pointer">
                  <Save className="w-3.5 h-3.5" /> Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function ShowCard({
  show,
  canManage,
  onCustomize,
  onOpenEpisodes,
}: {
  show: ShowItem;
  canManage: boolean;
  onCustomize: () => void;
  onOpenEpisodes: () => void;
}) {
  return (
    <div
      className="rounded-xl bg-[#0B111E] border border-white/[0.07] hover:border-white/15 p-4 flex flex-col justify-between gap-4 transition"
      style={{ borderTopColor: show.brand_color, borderTopWidth: '3px' }}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {show.logo_path && (
              <div className="h-10 w-14 rounded-lg bg-[#080C15] border border-white/[0.06] p-1.5 flex items-center justify-center shrink-0">
                <img src={show.logo_path} alt={show.title} className="max-h-full max-w-full object-contain" />
              </div>
            )}
            <div className="min-w-0">
              <span
                className="text-[10px] font-mono-tc font-bold px-1.5 py-0.5 rounded"
                style={{ backgroundColor: `${show.brand_color}22`, color: show.brand_color }}
              >
                {show.short_name}
              </span>
              <h3 className="font-display font-bold text-sm text-white mt-1 truncate">{show.title}</h3>
            </div>
          </div>
          <span className="font-mono-tc text-sm font-bold shrink-0" style={{ color: show.brand_color }}>
            {show.completionPct}%
          </span>
        </div>

        {(show.format || show.description) && (
          <p className="text-xs text-slate-400 mt-2.5 line-clamp-2">{show.format || show.description}</p>
        )}

        {/* Season Progress Bars */}
        <div className="mt-3.5 space-y-1.5">
          {show.seasons.map((sea) => (
            <div key={sea.id} className="text-[11px]">
              <div className="flex justify-between text-slate-400 mb-1">
                <span>{sea.title}</span>
                <span className="font-mono-tc">
                  {sea.episodeCount} {sea.episodeCount === 1 ? 'episode' : 'episodes'} · {sea.completionPct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${sea.completionPct}%`, backgroundColor: show.brand_color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={onOpenEpisodes}
          className="flex-1 py-2 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 hover:text-sky-200 text-xs text-white font-medium cursor-pointer transition"
        >
          View Episodes
        </button>
        {canManage && (
          <button
            onClick={onCustomize}
            className="px-3 py-2 rounded-lg bg-[#080C15] hover:bg-white/[0.06] border border-white/10 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer transition"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Customize
          </button>
        )}
      </div>
    </div>
  );
}
