import ParchmentTemplate from './ParchmentTemplate';
import RegentTemplate from './RegentTemplate';
import AtelierTemplate from './AtelierTemplate';
import ChronicleTemplate from './ChronicleTemplate';
import GoldExecutiveTemplate from './GoldExecutiveTemplate';
import HorizonTemplate from './HorizonTemplate';
import VisionaryTemplate from './VisionaryTemplate';
import ApexExecutiveTemplate from './ApexExecutiveTemplate';
import AtlasSidebarTemplate from './AtlasSidebarTemplate';
import IndigoLedgerTemplate from './IndigoLedgerTemplate';
import PinnacleTemplate from './PinnacleTemplate';
import ArchitectTemplate from './ArchitectTemplate';
import AtlasBannerTemplate from './AtlasBannerTemplate';
import BarATSTemplate from './BarATSTemplate';
import SlateRailTemplate from './SlateRailTemplate';
import BannerATSTemplate from './BannerATSTemplate';
import SlateSplitTemplate from './SlateSplitTemplate';
import BannerRailTemplate from './BannerRailTemplate';
import ATSBloomTemplate from './ATSBloomTemplate';
import ATSAdvancedTemplate from './ATSAdvancedTemplate';
import HaloSoftTemplate from './HaloSoftTemplate';
import HaloFrostTemplate from './HaloFrostTemplate';
import HaloPillTemplate from './HaloPillTemplate';
import ClassicATSTemplate from './ClassicATSTemplate';
import PlainATSTemplate from './PlainATSTemplate';
import HaloTimelineTemplate from './HaloTimelineTemplate';
import SlateATSTemplate from './SlateATSTemplate';
import HaloWaveTemplate from './HaloWaveTemplate';
import HaloBloomTemplate from './HaloBloomTemplate';
import VelvetTemplate from './VelvetTemplate';
import QuantumObsidianTemplate from './QuantumObsidianTemplate';
import SAStandardTemplate from './SAStandardTemplate';
import SAModernTemplate from './SAModernTemplate';
import SAModernStandardTemplate from './SAModernStandardTemplate';
import SASidebarTemplate from './SASidebarTemplate';
import SAHeritageTemplate from './SAHeritageTemplate';
import ProfessionalDarkTemplate from './ProfessionalDarkTemplate';
import NovaStandardTemplate from './NovaStandardTemplate';
import PrestigeIvoryTemplate from './PrestigeIvoryTemplate';
import PrestigeIvoryAltTemplate from './PrestigeIvoryAltTemplate';
import CorporateLegacyTemplate from './CorporateLegacyTemplate';
import CyberMatrixTemplate from './CyberMatrixTemplate';
import BordeauxEliteTemplate from './BordeauxEliteTemplate';
import LegacyEliteTemplate from './LegacyEliteTemplate';
import ClassicCenteredTemplate from './ClassicCenteredTemplate';
import ClassicRuledHeadingsTemplate from './ClassicRuledHeadingsTemplate';
import RuledSerifTemplate from './RuledSerifTemplate';
import ShadedBarsTemplate from './ShadedBarsTemplate';
import RuledCapsIconsTemplate from './RuledCapsIconsTemplate';
import LedgerColumnsTemplate from './LedgerColumnsTemplate';
import { TEMPLATE_COUNT } from '../../../data/templateCount';

// One entry per template, keyed by the id that ResumeBuilder saves.
export const TEMPLATE_COMPONENTS = {
  'parchment': ParchmentTemplate,
  'regent': RegentTemplate,
  'atelier': AtelierTemplate,
  'chronicle': ChronicleTemplate,
  'gold-executive': GoldExecutiveTemplate,
  'horizon': HorizonTemplate,
  'visionary': VisionaryTemplate,
  'apex-executive': ApexExecutiveTemplate,
  'atlas-sidebar': AtlasSidebarTemplate,
  'indigo-ledger': IndigoLedgerTemplate,
  'pinnacle': PinnacleTemplate,
  'architect': ArchitectTemplate,
  'atlas-banner': AtlasBannerTemplate,
  'bar-ats': BarATSTemplate,
  'slate-rail': SlateRailTemplate,
  'banner-ats': BannerATSTemplate,
  'slate-split': SlateSplitTemplate,
  'banner-rail': BannerRailTemplate,
  'ats-bloom': ATSBloomTemplate,
  'ats-advanced': ATSAdvancedTemplate,
  'halo-soft': HaloSoftTemplate,
  'halo-frost': HaloFrostTemplate,
  'halo-pill': HaloPillTemplate,
  'classic-ats': ClassicATSTemplate,
  'ats-clean': PlainATSTemplate,
  'halo-timeline': HaloTimelineTemplate,
  'slate-ats': SlateATSTemplate,
  'halo-wave': HaloWaveTemplate,
  'halo-bloom': HaloBloomTemplate,
  'velvet': VelvetTemplate,
  'quantum-obsidian': QuantumObsidianTemplate,
  'sa-standard': SAStandardTemplate,
  'sa-modern': SAModernTemplate,
  'sa-modern-standard': SAModernStandardTemplate,
  'sa-sidebar': SASidebarTemplate,
  'sa-heritage': SAHeritageTemplate,
  'professional-dark': ProfessionalDarkTemplate,
  'nova-standard': NovaStandardTemplate,
  'prestige-ivory': PrestigeIvoryTemplate,
  'prestige-ivory-alt': PrestigeIvoryAltTemplate,
  'corporate-legacy': CorporateLegacyTemplate,
  'cyber-matrix': CyberMatrixTemplate,
  'bordeaux-elite': BordeauxEliteTemplate,
  'legacy-elite': LegacyEliteTemplate,
  'classic-centered': ClassicCenteredTemplate,
  'classic-ruled-headings': ClassicRuledHeadingsTemplate,
  'ruled-serif': RuledSerifTemplate,
  'shaded-bars': ShadedBarsTemplate,
  'ruled-caps-icons': RuledCapsIconsTemplate,
  'ledger-columns': LedgerColumnsTemplate,
};

export const TEMPLATE_IDS = Object.keys(TEMPLATE_COMPONENTS);
if (import.meta.env?.DEV && TEMPLATE_IDS.length !== TEMPLATE_COUNT) {
  console.warn(`data/templateCount.js says ${TEMPLATE_COUNT} templates but ${TEMPLATE_IDS.length} are registered. Update TEMPLATE_COUNT.`);
}
export const DEFAULT_TEMPLATE = 'parchment';

export { LEGACY_TEMPLATE_IDS, resolveTemplateId } from './legacyTemplateIds';

export { ParchmentTemplate, RegentTemplate, AtelierTemplate, ChronicleTemplate, GoldExecutiveTemplate, HorizonTemplate, VisionaryTemplate, ApexExecutiveTemplate, AtlasSidebarTemplate, IndigoLedgerTemplate, PinnacleTemplate,
  ArchitectTemplate,
  AtlasBannerTemplate,
  BarATSTemplate,
  SlateRailTemplate,
  BannerATSTemplate,
  SlateSplitTemplate,
  BannerRailTemplate,
  ATSBloomTemplate,
  ATSAdvancedTemplate,
  HaloSoftTemplate,
  HaloFrostTemplate,
  HaloPillTemplate,
  ClassicATSTemplate,
  PlainATSTemplate,
  HaloTimelineTemplate,
  SlateATSTemplate,
  HaloWaveTemplate,
  HaloBloomTemplate,
  VelvetTemplate,
  QuantumObsidianTemplate,
  SAStandardTemplate,
  SAModernTemplate,
  SAModernStandardTemplate,
  SASidebarTemplate,
  SAHeritageTemplate,
  ProfessionalDarkTemplate,
  NovaStandardTemplate,
  PrestigeIvoryTemplate,
  PrestigeIvoryAltTemplate,
  CorporateLegacyTemplate,
  CyberMatrixTemplate,
  BordeauxEliteTemplate,
  LegacyEliteTemplate,
  ClassicCenteredTemplate,
  ClassicRuledHeadingsTemplate,
  RuledSerifTemplate,
  ShadedBarsTemplate,
  RuledCapsIconsTemplate,
  LedgerColumnsTemplate,
};
export { TemplateThumb, TEMPLATE_CARDS, TEMPLATE_GROUPS } from './TemplateThumbs';
export {
  IconPencil,
  IconTrash,
  PAGE_NUMBER_FORMATS,
  DEFAULT_PAGE_NUMBERS,
  normalizePageNumbers,
  PageNumberContext,
  WatermarkContext,
  SECTION_META,
  PAGE_WIDTH_PX,
  DEFAULT_ACCENT,
  ACCENT_SWATCHES,
} from './templateShared';
