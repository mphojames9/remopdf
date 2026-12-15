/*
  Which resume templates print the level of each skill (Novice ... Expert), and how.

    skillLevelDisplay(templateId)   'words' | 'visual' | 'none'
        words    the level is printed as a word next to the skill ("Leadership (Novice)", "Leadership · Novice")
        visual   the level is drawn as dots, bars or a filled pill (one dot of five is Novice); the word is only a tooltip
        none     the skills are plain text: the template never shows a level
    showsSkillLevels(templateId)    true unless 'none'
    TEMPLATES_WITHOUT_SKILL_LEVELS  [{ id, name }] for the advice on the Skills step

  Read off the templates themselves (what each Skills section renders), and kept here as plain data so the Skills step can
  warn about a Novice skill without rendering anything. When a template is added, add one line below; an unknown id counts
  as 'visual', which is the cautious answer (the person is warned rather than left unaware).
*/

export const SKILL_LEVEL_DISPLAY = {
  'parchment': { name: 'Parchment', shows: 'words' },
  'bar-ats': { name: 'Bar ATS', shows: 'words' },
  'banner-ats': { name: 'Banner ATS', shows: 'words' },
  'banner-rail': { name: 'Banner Rail', shows: 'words' },
  'classic-ats': { name: 'Classic ATS', shows: 'words' },
  'slate-ats': { name: 'Slate ATS', shows: 'words' },
  'quantum-obsidian': { name: 'Quantum Obsidian', shows: 'words' },
  'sa-standard': { name: 'SA Standard', shows: 'words' },
  'sa-modern': { name: 'SA Modern', shows: 'words' },
  'sa-modern-standard': { name: 'SA Modern Standard', shows: 'words' },
  'sa-sidebar': { name: 'SA Sidebar', shows: 'words' },
  'sa-heritage': { name: 'SA Heritage', shows: 'words' },
  'professional-dark': { name: 'Professional Dark', shows: 'words' },
  'nova-standard': { name: 'Nova Standard', shows: 'words' },
  'prestige-ivory-alt': { name: 'Prestige Ivory Alt', shows: 'words' },
  'corporate-legacy': { name: 'Corporate Legacy', shows: 'words' },
  'cyber-matrix': { name: 'Cyber Matrix', shows: 'words' },
  'bordeaux-elite': { name: 'Bordeaux Elite', shows: 'words' },
  'classic-centered': { name: 'Classic Centered', shows: 'words' },
  'classic-ruled-headings': { name: 'Classic Ruled Headings', shows: 'words' },
  'ruled-serif': { name: 'Ruled Serif', shows: 'words' },
  'shaded-bars': { name: 'Shaded Bars', shows: 'words' },
  'ruled-caps-icons': { name: 'Ruled Caps Icons', shows: 'words' },
  'ledger-columns': { name: 'Ledger Columns', shows: 'words' },

  'regent': { name: 'Regent', shows: 'visual' },
  'atelier': { name: 'Atelier', shows: 'visual' },
  'chronicle': { name: 'Chronicle', shows: 'visual' },
  'horizon': { name: 'Horizon', shows: 'visual' },
  'visionary': { name: 'Visionary', shows: 'visual' },
  'apex-executive': { name: 'Apex Executive', shows: 'visual' },
  'atlas-sidebar': { name: 'Atlas Sidebar', shows: 'visual' },
  'indigo-ledger': { name: 'Indigo Ledger', shows: 'visual' },
  'pinnacle': { name: 'Pinnacle', shows: 'visual' },
  'atlas-banner': { name: 'Atlas Banner', shows: 'visual' },
  'slate-rail': { name: 'Slate Rail', shows: 'visual' },
  'slate-split': { name: 'Slate Split', shows: 'visual' },
  'halo-soft': { name: 'Halo Soft', shows: 'visual' },
  'halo-frost': { name: 'Halo Frost', shows: 'visual' },
  'halo-pill': { name: 'Halo Pill', shows: 'visual' },
  'halo-timeline': { name: 'Halo Timeline', shows: 'visual' },
  'halo-wave': { name: 'Halo Wave', shows: 'visual' },
  'halo-bloom': { name: 'Halo Bloom', shows: 'visual' },
  'velvet': { name: 'Velvet', shows: 'visual' },

  'gold-executive': { name: 'Gold Executive', shows: 'none' },
  'architect': { name: 'Architect', shows: 'none' },
  'ats-bloom': { name: 'ATS Bloom', shows: 'none' },
  'ats-advanced': { name: 'ATS Advanced', shows: 'none' },
  'ats-clean': { name: 'Plain ATS', shows: 'none' },
  'prestige-ivory': { name: 'Prestige Ivory', shows: 'none' },
  'legacy-elite': { name: 'Legacy Elite', shows: 'none' },
};

export const skillLevelDisplay = (templateId) => (SKILL_LEVEL_DISPLAY[templateId] ? SKILL_LEVEL_DISPLAY[templateId].shows : 'visual');

export const showsSkillLevels = (templateId) => skillLevelDisplay(templateId) !== 'none';

export const templateName = (templateId) => (SKILL_LEVEL_DISPLAY[templateId] ? SKILL_LEVEL_DISPLAY[templateId].name : 'this');

// Plain-text templates first: they read cleanest to an ATS as well as to a person.
const PREFERRED_WITHOUT_LEVELS = ['ats-clean', 'ats-bloom', 'ats-advanced', 'architect', 'gold-executive'];
export const TEMPLATES_WITHOUT_SKILL_LEVELS = PREFERRED_WITHOUT_LEVELS.map((id) => ({ id, name: SKILL_LEVEL_DISPLAY[id].name }));
