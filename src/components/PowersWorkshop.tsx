import { useState } from 'react';
import { Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { computeAgentProfile, sanitizeForgedPower } from '../game/analytics';
import { DOCTRINE_PROFILES } from '../game/presets';
import type {
  AgentConfig,
  Doctrine,
  EffectType,
  PowerCategory,
  PowerDefinition,
  SideId,
} from '../game/types';
import { forgePowerWithAI } from '../services/aiClient';
import { FactionCrest } from './FactionCrest';

interface PowersWorkshopProps {
  configs: Record<SideId, AgentConfig>;
  powers: PowerDefinition[];
  onUpdateConfig: (side: SideId, patch: Partial<AgentConfig>) => void;
  onAssignPower: (side: SideId, slotIndex: number, powerId: string) => void;
  onAddPower: (power: PowerDefinition) => void;
  onDeleteCustomPower: (powerId: string) => void;
  onStartBattle: () => void;
}

const CATEGORIES: Array<'all' | PowerCategory> = ['all', 'strike', 'defense', 'control', 'restore'];

const CATEGORY_LABELS: Record<'all' | PowerCategory, string> = {
  all: 'All',
  strike: 'Strike',
  defense: 'Defense',
  control: 'Control',
  restore: 'Restore',
};

export function PowersWorkshop({
  configs,
  powers,
  onUpdateConfig,
  onAssignPower,
  onAddPower,
  onDeleteCustomPower,
  onStartBattle,
}: PowersWorkshopProps) {
  const [selectedSlot, setSelectedSlot] = useState<{ side: SideId; index: number }>({
    side: 'solaris',
    index: 0,
  });
  const [categoryFilter, setCategoryFilter] = useState<'all' | PowerCategory>('all');
  const [creatorMode, setCreatorMode] = useState<'ai' | 'manual'>('ai');

  // Shared form fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [manualCategory, setManualCategory] = useState<PowerCategory>('strike');
  const [manualEffect, setManualEffect] = useState<EffectType>('nova');
  const [manualMagnitude, setManualMagnitude] = useState(140);
  const [manualCost, setManualCost] = useState(32);
  const [manualCooldown, setManualCooldown] = useState(4.8);
  const [assignTarget, setAssignTarget] = useState<SideId | 'none'>('solaris');

  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [forging, setForging] = useState(false);

  const filteredPowers = powers.filter(
    (p) => categoryFilter === 'all' || p.category === categoryFilter
  );

  const powerMap = new Map(powers.map((p) => [p.id, p]));

  const handleForgeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 2) {
      setFormError('Enter a power name (at least 2 characters).');
      return;
    }
    if (trimmedDesc.length < 6) {
      setFormError('Enter a short description of what this power does.');
      return;
    }

    if (creatorMode === 'manual') {
      const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created = sanitizeForgedPower(
        {
          name: trimmedName,
          description: trimmedDesc,
          category: manualCategory,
          effectType: manualEffect,
          magnitude: manualMagnitude,
          energyCost: manualCost,
          cooldown: manualCooldown,
          stunDuration: manualCategory === 'control' ? 1.1 : 0,
        },
        id,
        'manual'
      );
      onAddPower(created);
      if (assignTarget !== 'none') {
        const slotIdx = assignTarget === selectedSlot.side ? selectedSlot.index : 0;
        onAssignPower(assignTarget, slotIdx, created.id);
      }
      setName('');
      setDescription('');
      setFormSuccess(`Added "${created.name}" to your power library.`);
      return;
    }

    setForging(true);
    try {
      const forged = await forgePowerWithAI(trimmedName, trimmedDesc);
      onAddPower(forged);
      if (assignTarget !== 'none') {
        const slotIdx = assignTarget === selectedSlot.side ? selectedSlot.index : 0;
        onAssignPower(assignTarget, slotIdx, forged.id);
      }
      setName('');
      setDescription('');
      setFormSuccess(`Forged "${forged.name}" (${CATEGORY_LABELS[forged.category]} · ${forged.magnitude} power).`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to forge power with AI right now.');
    } finally {
      setForging(false);
    }
  };

  const renderAgentPanel = (side: SideId) => {
    const config = configs[side];
    const profile = computeAgentProfile(config.powerIds, powers);
    const accent = side === 'solaris' ? '#D9480F' : '#1D4ED8';

    return (
      <section className="bg-white rounded-2xl border border-black/10 p-5 flex flex-col gap-4">
        <div className="flex items-center gap-3.5">
          <FactionCrest side={side} size={48} className="border border-black/10" />
          <div className="flex-1 min-w-0">
            <label htmlFor={`name-${side}`} className="sr-only">
              {side === 'solaris' ? 'Left side name' : 'Right side name'}
            </label>
            <input
              id={`name-${side}`}
              type="text"
              maxLength={20}
              value={config.name}
              onChange={(e) => onUpdateConfig(side, { name: e.target.value || (side === 'solaris' ? 'Solaris' : 'Vesper') })}
              className="w-full text-lg font-bold font-display text-[#17171A] bg-transparent border-b border-transparent focus:border-black/25 focus:outline-none py-0.5"
            />
            <div className="text-xs text-[#5C5C66] mt-0.5">{config.subtitle}</div>
          </div>
        </div>

        {/* Doctrine selector */}
        <div className="space-y-1.5">
          <label htmlFor={`doctrine-${side}`} className="text-xs font-medium text-[#5C5C66] block">
            AI Doctrine
          </label>
          <select
            id={`doctrine-${side}`}
            value={config.doctrine}
            onChange={(e) => onUpdateConfig(side, { doctrine: e.target.value as Doctrine })}
            className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] px-3 text-sm font-medium text-[#17171A] border border-black/8 focus:outline-none focus:ring-2 focus:ring-black/20"
          >
            {(Object.keys(DOCTRINE_PROFILES) as Doctrine[]).map((key) => (
              <option key={key} value={key}>
                {DOCTRINE_PROFILES[key].label} — {DOCTRINE_PROFILES[key].description}
              </option>
            ))}
          </select>
        </div>

        {/* Calculated profile bars */}
        <div className="grid grid-cols-4 gap-3 pt-1">
          {[
            { label: 'Atk', value: profile.attack },
            { label: 'Def', value: profile.defense },
            { label: 'Ctrl', value: profile.control },
            { label: 'Heal', value: profile.restore },
          ].map((stat) => (
            <div key={stat.label}>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[#5C5C66]">{stat.label}</span>
                <span className="font-mono tabular-nums font-semibold text-[#17171A]">
                  {stat.value}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#ECEAE3] overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-200"
                  style={{ width: `${stat.value}%`, backgroundColor: accent }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* 3 Active power slots */}
        <div className="space-y-2 pt-2 border-t border-black/8">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#17171A]">Equipped Powers (3)</span>
            <span className="text-[#5C5C66] font-mono tabular-nums">
              avg {profile.avgCost} en · {profile.avgCooldown}s cd
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {config.powerIds.map((pid, idx) => {
              const p = powerMap.get(pid);
              const isSelected = selectedSlot.side === side && selectedSlot.index === idx;
              return (
                <button
                  key={`${side}-slot-${idx}`}
                  type="button"
                  onClick={() => setSelectedSlot({ side, index: idx })}
                  className={`w-full min-h-[54px] text-left rounded-xl px-3.5 py-2.5 border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#F8F7F4] border-[#17171A] ring-1 ring-[#17171A]'
                      : 'bg-[#FAF9F6] border-black/8 hover:border-black/20'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#17171A] truncate">
                      {idx + 1}. {p?.name ?? pid}
                    </div>
                    <div className="text-xs text-[#5C5C66] truncate">
                      {p
                        ? `${CATEGORY_LABELS[p.category]} · ${p.effectType} · ${p.magnitude} pwr · ${p.cooldown}s`
                        : 'Select a power below'}
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-[#5C5C66] shrink-0">
                    {isSelected ? 'Editing' : 'Swap'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  return (
    <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-6 pb-28 lg:pb-12 flex flex-col gap-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#17171A] tracking-tight">
            Powers & Loadouts
          </h1>
          <p className="text-sm text-[#5C5C66] mt-1">
            Assign three powers to each AI side or create new abilities tailored to any strategy.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartBattle}
          className="min-h-[46px] px-5 rounded-xl bg-[#17171A] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#2A2A2F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Play size={16} fill="currentColor" />
          Launch Duel
        </button>
      </div>

      {/* Both competing sides */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {renderAgentPanel('solaris')}
        {renderAgentPanel('vesper')}
      </div>

      {/* Custom Power Creator */}
      <section className="bg-white rounded-2xl border border-black/10 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/8">
          <div>
            <h2 className="text-lg font-bold text-[#17171A]">Create Custom Power</h2>
            <p className="text-xs text-[#5C5C66] mt-0.5">
              Describe any ability for Gemini to balance, or set exact stats manually.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F3EF] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setCreatorMode('ai')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                creatorMode === 'ai' ? 'bg-white text-[#17171A] shadow-sm' : 'text-[#5C5C66]'
              }`}
            >
              <Sparkles size={13} />
              Forge with AI
            </button>
            <button
              type="button"
              onClick={() => setCreatorMode('manual')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                creatorMode === 'manual' ? 'bg-white text-[#17171A] shadow-sm' : 'text-[#5C5C66]'
              }`}
            >
              <Plus size={13} />
              Manual Builder
            </button>
          </div>
        </div>

        <form onSubmit={handleForgeSubmit} className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4">
            <label htmlFor="power-name" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
              Power Name
            </label>
            <input
              id="power-name"
              type="text"
              placeholder="e.g. Gravity Anchor"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] border border-black/10 px-3.5 text-sm text-[#17171A] focus:outline-none focus:ring-2 focus:ring-[#17171A]/20"
            />
          </div>

          <div className="md:col-span-5">
            <label htmlFor="power-desc" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
              Effect Description
            </label>
            <input
              id="power-desc"
              type="text"
              placeholder="e.g. Pulls and stuns the foe with heavy radial pressure"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] border border-black/10 px-3.5 text-sm text-[#17171A] focus:outline-none focus:ring-2 focus:ring-[#17171A]/20"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="power-assign" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
              Auto-Equip To
            </label>
            <select
              id="power-assign"
              value={assignTarget}
              onChange={(e) => setAssignTarget(e.target.value as SideId | 'none')}
              className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] border border-black/10 px-3 text-sm text-[#17171A] focus:outline-none"
            >
              <option value="solaris">{configs.solaris.name} (slot {selectedSlot.side === 'solaris' ? selectedSlot.index + 1 : 1})</option>
              <option value="vesper">{configs.vesper.name} (slot {selectedSlot.side === 'vesper' ? selectedSlot.index + 1 : 1})</option>
              <option value="none">Library only</option>
            </select>
          </div>

          {creatorMode === 'manual' && (
            <>
              <div className="md:col-span-3">
                <label htmlFor="manual-cat" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
                  Category
                </label>
                <select
                  id="manual-cat"
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as PowerCategory)}
                  className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] border border-black/10 px-3 text-sm text-[#17171A]"
                >
                  <option value="strike">Strike</option>
                  <option value="defense">Defense</option>
                  <option value="control">Control</option>
                  <option value="restore">Restore</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <label htmlFor="manual-effect" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
                  Animation Style
                </label>
                <select
                  id="manual-effect"
                  value={manualEffect}
                  onChange={(e) => setManualEffect(e.target.value as EffectType)}
                  className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] border border-black/10 px-3 text-sm text-[#17171A]"
                >
                  <option value="beam">Beam Lance</option>
                  <option value="volley">Triple Volley</option>
                  <option value="nova">Shockwave Nova</option>
                  <option value="dash">Dash Strike</option>
                  <option value="shield">Shield Dome</option>
                  <option value="tether">Control Tether</option>
                  <option value="drain">Siphon Drain</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="manual-mag" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
                  Power ({manualMagnitude})
                </label>
                <input
                  id="manual-mag"
                  type="range"
                  min={50}
                  max={210}
                  value={manualMagnitude}
                  onChange={(e) => setManualMagnitude(Number(e.target.value))}
                  className="w-full accent-[#17171A] mt-2"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="manual-cost" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
                  Energy ({manualCost})
                </label>
                <input
                  id="manual-cost"
                  type="range"
                  min={18}
                  max={55}
                  value={manualCost}
                  onChange={(e) => setManualCost(Number(e.target.value))}
                  className="w-full accent-[#17171A] mt-2"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="manual-cd" className="block text-xs font-medium text-[#5C5C66] mb-1.5">
                  Cooldown ({manualCooldown.toFixed(1)}s)
                </label>
                <input
                  id="manual-cd"
                  type="range"
                  min={3}
                  max={9}
                  step={0.2}
                  value={manualCooldown}
                  onChange={(e) => setManualCooldown(Number(e.target.value))}
                  className="w-full accent-[#17171A] mt-2"
                />
              </div>
            </>
          )}

          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="min-h-[20px]">
              {formError && (
                <p className="text-xs font-medium text-[#B91C1C]" role="alert">
                  {formError}
                </p>
              )}
              {formSuccess && (
                <p className="text-xs font-medium text-[#059669]" role="status">
                  {formSuccess}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={forging}
              className="min-h-[44px] px-5 rounded-xl bg-[#17171A] text-white text-sm font-semibold hover:bg-[#2A2A2F] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {creatorMode === 'ai'
                ? forging
                  ? 'Forging…'
                  : 'Forge Power'
                : 'Add Power'}
            </button>
          </div>
        </form>
      </section>

      {/* Power Library Grid */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#17171A]">
            Power Library <span className="text-[#5C5C66] font-normal text-sm">({filteredPowers.length})</span>
          </h2>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EAE8E1] overflow-x-auto">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-white text-[#17171A] shadow-sm'
                    : 'text-[#5C5C66] hover:text-[#17171A]'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPowers.map((power) => {
            const onSolaris = configs.solaris.powerIds.includes(power.id);
            const onVesper = configs.vesper.powerIds.includes(power.id);
            return (
              <div
                key={power.id}
                className="bg-white rounded-2xl border border-black/10 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[#17171A] truncate">
                        {power.name}
                      </h3>
                      <p className="text-xs text-[#5C5C66] mt-0.5 tabular-nums">
                        {CATEGORY_LABELS[power.category]} · {power.effectType}
                        {power.isCustom ? ` · ${power.origin === 'ai' ? 'AI forged' : 'Custom'}` : ''}
                      </p>
                    </div>
                    {power.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomPower(power.id)}
                        aria-label={`Delete ${power.name}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg text-[#5C5C66] hover:text-[#B91C1C] hover:bg-red-50 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-[#3A3A40] leading-relaxed mt-2.5">
                    {power.description}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-black/6 grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div>
                      <span className="text-[#5C5C66] block text-[11px]">Power</span>
                      <span className="font-mono font-semibold text-[#17171A]">{power.magnitude}</span>
                    </div>
                    <div>
                      <span className="text-[#5C5C66] block text-[11px]">Energy</span>
                      <span className="font-mono font-semibold text-[#17171A]">{power.energyCost}</span>
                    </div>
                    <div>
                      <span className="text-[#5C5C66] block text-[11px]">Cooldown</span>
                      <span className="font-mono font-semibold text-[#17171A]">{power.cooldown.toFixed(1)}s</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onAssignPower(
                        'solaris',
                        selectedSlot.side === 'solaris' ? selectedSlot.index : 0,
                        power.id
                      )
                    }
                    className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap px-2 ${
                      onSolaris
                        ? 'bg-[#FFF1E8] text-[#D9480F] border-[#D9480F]/30'
                        : 'bg-[#F6F5F1] text-[#17171A] border-transparent hover:border-black/15'
                    }`}
                  >
                    {onSolaris ? `On ${configs.solaris.name}` : `Set ${configs.solaris.name}`}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAssignPower(
                        'vesper',
                        selectedSlot.side === 'vesper' ? selectedSlot.index : 0,
                        power.id
                      )
                    }
                    className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap px-2 ${
                      onVesper
                        ? 'bg-[#EBF2FF] text-[#1D4ED8] border-[#1D4ED8]/30'
                        : 'bg-[#F6F5F1] text-[#17171A] border-transparent hover:border-black/15'
                    }`}
                  >
                    {onVesper ? `On ${configs.vesper.name}` : `Set ${configs.vesper.name}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
