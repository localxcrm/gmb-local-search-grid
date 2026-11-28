import { useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  CategoryPills,
  CheckItem,
  CheckList,
  Checkbox,
  ConfirmDialog,
  CopyField,
  CopyFieldList,
  CostEstimate,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  GlassCard,
  Icon,
  ICON_NAMES,
  IconButton,
  Input,
  KeyStatus,
  List,
  ListItem,
  Logo,
  Notice,
  PageShell,
  Pill,
  Progress,
  Radio,
  RadioGroup,
  RankLegend,
  RankPin,
  Rating,
  Section,
  Segmented,
  Select,
  Skeleton,
  SkeletonLines,
  Spinner,
  Stat,
  StatGrid,
  Switch,
  TabBar,
  Textarea,
} from '@/components/ui';
import icon16 from '../public/icon/16.png';
import icon32 from '../public/icon/32.png';
import icon48 from '../public/icon/48.png';
import icon128 from '../public/icon/128.png';
import { competitors } from './data';
import { PANEL_TAB_ITEMS, type PanelTab } from './PanelFrame';

export type ThemeChoice = 'auto' | 'light' | 'dark';

type ThemeName = 'light' | 'dark';

/** Renders the same block twice, one half per theme. */
function Both({ children }: { children: (theme: ThemeName) => ReactNode }) {
  return (
    <div className="g-both">
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className="g-theme" data-theme={theme}>
          <span className="g-label">{theme}</span>
          {children(theme)}
        </div>
      ))}
    </div>
  );
}

function Swatches({ names }: { names: readonly string[] }) {
  return (
    <div className="g-swatches">
      {names.map((name) => (
        <div key={name} className="g-swatch">
          <div className="g-swatch__chip" style={{ background: `var(--${name})` }} />
          <span className="g-swatch__name" title={`--${name}`}>
            --{name}
          </span>
        </div>
      ))}
    </div>
  );
}

const SCALE = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const SEMANTIC = [
  'color-canvas',
  'color-surface',
  'color-surface-solid',
  'color-well',
  'color-track',
  'color-control',
  'color-field',
  'color-ink',
  'color-ink-2',
  'color-ink-3',
  'color-line-strong',
  'color-action',
  'color-action-fill',
  'color-action-text',
  'color-action-soft',
  'glass-tint',
];
const STATES = ['ok', 'warn', 'error', 'info'].flatMap((state) => [
  `color-${state}`,
  `color-${state}-bg`,
  `color-${state}-border`,
]);
const HEAT = ['top3', 'top10', 'top20', 'out', 'none'].map((band) => `color-heat-${band}`);
const RADII = ['tiny', 'inner', 'control', 'card', 'panel', 'sheet', 'pill'];
const SHADOWS = ['raised', 'floating', 'overlay'];
const TYPE: ReadonlyArray<[string, string]> = [
  ['text-caption', 'Caption 11 · counts, hints, table headers'],
  ['text-label', 'Label 12 · controls, table cells, meta lines'],
  ['text-body', 'Body 13 · the default text of the panel'],
  ['text-title', 'Title 15 · names and dialog headings'],
  ['text-heading', 'Heading 18 · page titles'],
  ['text-metric', 'Metric 22 · 4.7  6.9  27%'],
];

function Tokens() {
  return (
    <Section size="lg" title="Tokens" description="src/styles/tokens.css">
      <Both>
        {() => (
          <>
            <p className="ui-eyebrow">Brand</p>
            <Swatches names={SCALE.map((step) => `color-brand-${step}`)} />
            <p className="ui-eyebrow">Graphite</p>
            <Swatches names={[0, ...SCALE].map((step) => `color-graphite-${step}`)} />
            <p className="ui-eyebrow">Semantic</p>
            <Swatches names={SEMANTIC} />
            <p className="ui-eyebrow">States</p>
            <Swatches names={STATES} />
            <p className="ui-eyebrow">Heat bands</p>
            <Swatches names={HEAT} />
            <p className="ui-eyebrow">Radii</p>
            <div className="g-row">
              {RADII.map((name) => (
                <div
                  key={name}
                  className="g-radius"
                  style={{ borderRadius: `var(--radius-${name})` }}
                >
                  {name}
                </div>
              ))}
            </div>
            <p className="ui-eyebrow">Shadows</p>
            <div className="g-row">
              {SHADOWS.map((name) => (
                <div
                  key={name}
                  className="g-shadow"
                  style={{ boxShadow: `var(--shadow-${name}), var(--glass-specular)` }}
                >
                  {name}
                </div>
              ))}
            </div>
            <p className="ui-eyebrow">Type</p>
            <div className="g-stack">
              {TYPE.map(([name, sample]) => (
                <div
                  key={name}
                  className="ui-num"
                  style={{
                    fontSize: `var(--${name})`,
                    lineHeight: `var(--${name}--line-height)`,
                    fontWeight: name === 'text-metric' ? 700 : name === 'text-body' ? 400 : 600,
                  }}
                >
                  {sample}
                </div>
              ))}
            </div>
          </>
        )}
      </Both>
    </Section>
  );
}

function Brand() {
  return (
    <Section
      size="lg"
      title="Mark and icons"
      description="src/assets/brand, public/icon, icons.tsx"
    >
      <Both>
        {() => (
          <>
            <p className="ui-eyebrow">Logo component</p>
            <div className="g-row items-end">
              {[16, 20, 24, 32, 48, 96].map((size) => (
                <div key={size} className="grid justify-items-center gap-1">
                  <Logo size={size} />
                  <span className="g-label">{size}</span>
                </div>
              ))}
            </div>
            <p className="ui-eyebrow">
              Generated PNGs (as the browser shows them), and 16 px at 6×
            </p>
            <div className="g-row items-end">
              {[
                [icon16, 16],
                [icon32, 32],
                [icon48, 48],
                [icon128, 128],
              ].map(([src, size]) => (
                <img
                  key={size}
                  src={String(src)}
                  width={Number(size)}
                  height={Number(size)}
                  alt=""
                />
              ))}
              <img
                src={icon16}
                width={96}
                height={96}
                alt="The 16 px icon enlarged six times"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
            <p className="ui-eyebrow">Icons (16 px, 1.6 px stroke)</p>
            <div className="flex flex-wrap">
              {ICON_NAMES.map((name) => (
                <div key={name} className="g-icon">
                  <Icon name={name} size={20} />
                  <span className="g-label">{name}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Both>
    </Section>
  );
}

function Controls() {
  const [seg, setSeg] = useState<'5' | '7' | '9'>('7');
  return (
    <Section size="lg" title="Buttons and form controls">
      <Both>
        {(theme) => (
          <GlassCard className="g-stack">
            <p className="ui-eyebrow">Button: variants</p>
            <div className="g-row">
              <Button variant="primary">Run scan</Button>
              <Button>Test connection</Button>
              <Button variant="ghost">Find categories</Button>
              <Button variant="ghost" tone="neutral">
                Cancel
              </Button>
              <Button variant="danger">Erase all keys</Button>
            </div>
            <p className="ui-eyebrow">Sizes, icons, loading, disabled</p>
            <div className="g-row">
              <Button variant="primary" size="lg" iconStart={<Icon name="play" />}>
                Large
              </Button>
              <Button variant="primary">Medium</Button>
              <Button variant="primary" size="sm">
                Small
              </Button>
              <Button size="sm" iconStart={<Icon name="refresh" size={14} />}>
                Refresh
              </Button>
              <Button variant="primary" loading>
                Scanning
              </Button>
              <Button loading>Testing</Button>
              <Button variant="primary" disabled>
                Disabled
              </Button>
              <Button disabled>Disabled</Button>
            </div>
            <p className="ui-eyebrow">Toggles (aria-pressed): quick filters</p>
            <div className="g-row" role="group" aria-label="Photos">
              <Button size="sm" aria-pressed>
                With photos
              </Button>
              <Button size="sm" aria-pressed={false}>
                Without photos
              </Button>
              <Button size="sm" variant="ghost" tone="neutral" aria-pressed>
                Ghost, pressed
              </Button>
            </div>
            <p className="ui-eyebrow">IconButton</p>
            <div className="g-row">
              <IconButton label="Settings">
                <Icon name="settings" />
              </IconButton>
              <IconButton label="Copy" size="sm">
                <Icon name="copy" size={14} />
              </IconButton>
              <IconButton label="Refresh" variant="secondary">
                <Icon name="refresh" />
              </IconButton>
              <IconButton label="Delete" variant="secondary" size="sm" disabled>
                <Icon name="trash" size={14} />
              </IconButton>
              <Spinner label="Loading" />
              <Spinner size="lg" label="Loading" />
            </div>
            <hr className="ui-divider" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Keyword" required hint="What people type in the search.">
                <Input placeholder="dentist near me" />
              </Field>
              <Field label="API key" error="The provider refused this key (401).">
                <Input type="password" mono defaultValue="galleryvalue" />
              </Field>
              <Field label="With an icon and a unit">
                <Input defaultValue="3" start={<Icon name="pin" size={14} />} end="mi" />
              </Field>
              <Field label="Disabled">
                <Input defaultValue="Read only for now" disabled />
              </Field>
              <Field label="Coverage radius">
                <Select defaultValue="3">
                  <option value="1">1 mi</option>
                  <option value="3">3 mi</option>
                  <option value="10">10 mi</option>
                </Select>
              </Field>
              <Field label="Small controls">
                <div className="grid grid-cols-2 gap-2">
                  <Input size="sm" placeholder="Filter" aria-label="Filter" />
                  <Select size="sm" aria-label="Sort" defaultValue="new">
                    <option value="new">Newest</option>
                    <option value="low">Lowest</option>
                  </Select>
                </div>
              </Field>
            </div>
            <Field
              label="Notes for the AI"
              hint="Sent to the model inside the delimited data block."
            >
              <Textarea rows={3} placeholder="Tone, offers, what to avoid" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="g-stack">
                <Checkbox label="Include the map" defaultChecked />
                <Checkbox label="Include competitors" hint="Up to 20 businesses." />
                <Checkbox label="Some selected" indeterminate />
                <Checkbox label="Disabled" disabled defaultChecked />
              </div>
              <RadioGroup legend="Tone">
                <Radio name={`tone-${theme}`} label="Friendly" defaultChecked />
                <Radio name={`tone-${theme}`} label="Formal" />
                <Radio
                  name={`tone-${theme}`}
                  label="Apologetic"
                  hint="Suggested for 1 and 2 stars."
                />
              </RadioGroup>
            </div>
            <div className="g-stack">
              <Switch label="On for this tab" defaultChecked />
              <Switch layout="row" label="Only on click" hint="Nothing is read until you ask." />
              <Switch layout="row" label="Disabled" disabled defaultChecked />
            </div>
            <Field label="Grid size" group hint="Segmented: one choice out of a few.">
              <Segmented
                label="Grid size"
                value={seg}
                onChange={setSeg}
                options={[
                  { value: '5', label: '5×5' },
                  { value: '7', label: '7×7' },
                  { value: '9', label: '9×9' },
                ]}
              />
            </Field>
          </GlassCard>
        )}
      </Both>
    </Section>
  );
}

function Navigation() {
  const [tab, setTab] = useState<PanelTab>('audit');
  const [sub, setSub] = useState('post');
  return (
    <Section
      size="lg"
      title="TabBar"
      description="Nine modules in a 344 px header, and a few equal tabs."
    >
      <Both>
        {(theme) => (
          <>
            <div className="ui-glass rounded-panel p-2" style={{ width: 344, maxWidth: '100%' }}>
              <TabBar
                label="Modules"
                idPrefix={`g-${theme}`}
                items={PANEL_TAB_ITEMS}
                value={tab}
                onChange={setTab}
              />
            </div>
            <GlassCard style={{ width: 344, maxWidth: '100%' }}>
              <TabBar
                variant="fill"
                label="AI tools"
                idPrefix={`g-sub-${theme}`}
                items={[
                  { id: 'post', label: 'Post' },
                  { id: 'reply', label: 'Reply' },
                  { id: 'faq', label: 'FAQ' },
                ]}
                value={sub}
                onChange={setSub}
              />
            </GlassCard>
          </>
        )}
      </Both>
    </Section>
  );
}

function Surfaces() {
  return (
    <Section size="lg" title="Cards, sections, notices">
      <Both>
        {() => (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <GlassCard>
                <p className="font-semibold">frost (default)</p>
                <p className="text-label text-ink-2">
                  Translucent, no blur. Any number may scroll.
                </p>
              </GlassCard>
              <GlassCard tone="accent">
                <p className="font-semibold">accent</p>
                <p className="text-label text-ink-2">The one block to notice.</p>
              </GlassCard>
              <GlassCard tone="solid">
                <p className="font-semibold">solid</p>
                <p className="text-label text-ink-2">Opaque, nothing shows through.</p>
              </GlassCard>
              <GlassCard>
                <p className="font-semibold">frost with a well</p>
                <GlassCard tone="inset" className="mt-2 text-label text-ink-2">
                  inset: a flat well inside a card.
                </GlassCard>
              </GlassCard>
            </div>
            <Section
              title="Section title"
              description="One line that says what the block is."
              actions={<Button size="sm">Action</Button>}
              card
            >
              <p className="text-ink-2">Content of the section, inside a card.</p>
            </Section>
            <Section kind="eyebrow" title="Eyebrow section" level={3}>
              <Notice>Neutral: a plain hint in the flow of the page.</Notice>
              <Notice tone="info" title="Info">
                Reviews are read from what the page already loaded.
              </Notice>
              <Notice tone="ok" title="Saved">
                The key works. Balance: $18.42.
              </Notice>
              <Notice
                tone="warn"
                title="This tab needs a reload"
                actions={
                  <Button size="sm" variant="primary">
                    Reload tab
                  </Button>
                }
              >
                It was open before the extension was installed.
              </Notice>
              <Notice tone="error" title="Scan failed" onDismiss={() => undefined}>
                The provider rejected the credentials (40100). Check the key in Settings.
              </Notice>
            </Section>
          </>
        )}
      </Both>
    </Section>
  );
}

function DataDisplay() {
  return (
    <Section size="lg" title="Data">
      <Both>
        {() => (
          <>
            <div className="g-row">
              <Badge>Neutral</Badge>
              <Badge tone="brand">Free</Badge>
              <Badge tone="ok" icon={<Icon name="check" size={12} />}>
                Connected
              </Badge>
              <Badge tone="warn">No reply</Badge>
              <Badge tone="error">Key rejected</Badge>
              <Badge tone="info">Economy</Badge>
              <Badge tone="solid">Live</Badge>
            </div>
            <CategoryPills
              label="Categories"
              primary="Dentist"
              secondary={['Cosmetic dentist', 'Emergency dental service']}
            />
            <CategoryPills
              label="Categories"
              primary="Bakery"
              emptyLabel="No secondary categories"
            />
            <div className="g-row">
              <Pill>A loose pill</Pill>
              <Rating value={4.6} count={881} />
              <Rating value={2.5} showValue={false} />
            </div>
            <StatGrid>
              <Stat
                label="Avg. rank"
                value="6.9"
                delta={{ value: '0.8', trend: 'up', label: 'Improved by' }}
                hint="vs. last scan"
              />
              <Stat label="SoLV" value="27" unit="%" />
              <Stat
                label="Reviews / mo"
                value="14"
                delta={{ value: '3', trend: 'down', label: 'Down by' }}
              />
            </StatGrid>
            <GlassCard>
              <StatGrid>
                <Stat flat label="Rating" value="4.7" tone="ok" />
                <Stat flat label="Reply rate" value="38" unit="%" tone="warn" />
                <Stat flat label="Failed points" value="6" tone="error" />
              </StatGrid>
            </GlassCard>
            <DataTable
              caption="Competitors, scrolling under a sticky header"
              maxHeight={168}
              columns={[
                {
                  id: 'pin',
                  header: '#',
                  width: 36,
                  cell: (row) => <RankPin rank={Math.round(row.avgRank)} size={20} />,
                },
                { id: 'name', header: 'Business', rowHeader: true, cell: (row) => row.name },
                { id: 'avg', header: 'Avg.', numeric: true, cell: (row) => row.avgRank.toFixed(1) },
                { id: 'top3', header: 'Top 3', numeric: true, cell: (row) => `${row.top3}%` },
              ]}
              rows={competitors}
              getRowKey={(row) => row.name}
              isHighlighted={(row) => Boolean(row.own)}
            />
            <DataTable
              caption="An empty table"
              columns={[
                { id: 'a', header: 'Keyword', cell: () => null },
                { id: 'b', header: 'Date', cell: () => null },
              ]}
              rows={[]}
              getRowKey={(_row, index) => index}
              empty="No scans for this profile yet."
            />
            <div className="g-row">
              {[1, 3, 4, 10, 11, 20, 21, null].map((rank, index) => (
                <RankPin key={index} rank={rank} />
              ))}
              <RankPin rank={null} status="failed" />
              <RankPin rank={null} status="pending" />
              <RankPin rank={2} size={32} />
              <RankPin rank={15} size={20} />
            </div>
            <RankLegend />
          </>
        )}
      </Both>
    </Section>
  );
}

function Feedback() {
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <Section size="lg" title="Feedback, lists and the rest">
      <Both>
        {() => (
          <>
            <GlassCard className="g-stack">
              <Progress label="Loading reviews" value={320} max={881} count />
              <Progress label="Scanning the grid" value={37} max={49} count="37 of 49 points" />
              <Progress label="Quota used" value={92} tone="warn" size="sm" count="92%" />
              <Progress label="Waiting for the queue" />
            </GlassCard>
            <GlassCard className="g-stack" aria-busy="true">
              <div className="flex items-center gap-3">
                <Skeleton shape="circle" width={36} height={36} />
                <div className="grid flex-1 gap-2">
                  <Skeleton width="50%" height={14} />
                  <Skeleton width="80%" />
                </div>
              </div>
              <SkeletonLines count={3} />
              <Skeleton shape="card" height={64} />
            </GlassCard>
            <GlassCard padding="none">
              <CopyFieldList>
                <CopyField
                  label="Place ID"
                  value="ChIJgalleryExample0000000000"
                  onCopy={() => undefined}
                />
                <CopyField
                  label="Review link"
                  value="https://example.com/writereview?placeid=gallery"
                  href="https://example.com/writereview?placeid=gallery"
                  onCopy={() => undefined}
                />
                <CopyField label="KG ID" />
              </CopyFieldList>
            </GlassCard>
            <CostEstimate estimated={0.098} detail="49 points × $0.002, Live mode" />
            <CostEstimate estimated={0.098} actual={0.0964} />
            <KeyStatus
              label="API keys"
              items={[
                { id: 'dataforseo', name: 'DataForSEO', configured: true },
                { id: 'openai', name: 'OpenAI', configured: true },
                { id: 'anthropic', name: 'Anthropic', configured: false },
              ]}
            />
            <GlassCard padding="none">
              <List>
                <ListItem
                  title="Northgate Family Dentistry"
                  meta="★ Dentist · 2 secondary · 4.5 ★ (312)"
                  trail={<Icon name="chevronRight" />}
                  onClick={() => undefined}
                />
                <ListItem
                  lead={<RankPin rank={7} size={22} />}
                  title="dentist near me"
                  meta="7×7 · 3 mi · 12 Nov 2026"
                  trail={<Badge tone="info">Economy</Badge>}
                />
              </List>
            </GlassCard>
            <GlassCard>
              <CheckList>
                <CheckItem status="pass">Profile is claimed</CheckItem>
                <CheckItem status="fail">Posted in the last 30 days</CheckItem>
                <CheckItem status="unknown" note="not available yet">
                  Opening hours listed
                </CheckItem>
              </CheckList>
            </GlassCard>
            <GlassCard>
              <EmptyState
                icon="history"
                title="No scans yet"
                description="Run a Geogrid scan and it shows up here, ready to compare with the next one."
                action={<Button variant="primary">Open Geogrid</Button>}
              />
            </GlassCard>
            <GlassCard className="g-stack">
              <p className="ui-eyebrow">Disclosure (native details)</p>
              <details className="ui-disclosure">
                <summary>Show as table</summary>
                <p className="text-label text-ink-2">
                  The same numbers as the chart, row by row, for screen readers and for copying.
                </p>
              </details>
              <details className="ui-disclosure" open>
                <summary>Saved audits (2)</summary>
                <List density="compact">
                  <ListItem title="Reviews audit" meta="Nov 12, 881 reviews" />
                  <ListItem title="Posts audit" meta="Nov 3, 42 posts" />
                </List>
              </details>
            </GlassCard>
          </>
        )}
      </Both>
      <div className="g-row">
        <Button onClick={() => setDialog(true)}>Open a dialog</Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          Open a confirmation
        </Button>
      </div>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Compare two scans"
        actions={
          <Button variant="primary" onClick={() => setDialog(false)}>
            Done
          </Button>
        }
      >
        Pick a second scan of the same keyword to see what moved.
      </Dialog>
      <ConfirmDialog
        open={confirm}
        tone="danger"
        title="Delete this scan?"
        description="It is removed from the history on this device. This cannot be undone."
        confirmLabel="Delete scan"
        onConfirm={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      />
    </Section>
  );
}

const SCREENS: ReadonlyArray<{ id: string; title: string; widths: number[]; height: number }> = [
  { id: 'audit', title: 'Audit', widths: [360, 520], height: 760 },
  { id: 'geogrid', title: 'Geogrid', widths: [360, 520], height: 760 },
  { id: 'reviews', title: 'Reviews', widths: [360, 520], height: 760 },
  { id: 'options', title: 'Options', widths: [900], height: 760 },
  { id: 'report', title: 'Report (print base)', widths: [860], height: 760 },
  { id: 'content', title: 'Blocks injected in the host page', widths: [900], height: 520 },
];

function Screens({ theme }: { theme: ThemeChoice }) {
  const frameTheme = theme === 'auto' ? '' : `&theme=${theme}`;
  return (
    <Section
      size="lg"
      title="Screens"
      description="Built with the kit and mock data, each in a real viewport of that width."
    >
      {SCREENS.map((screen) => (
        <div key={screen.id} className="g-stack">
          <p className="ui-eyebrow">{screen.title}</p>
          <div className="g-frames">
            {screen.widths.map((width) => (
              <div key={width} className="g-frame">
                <span className="g-label">
                  {width} px ·{' '}
                  <a className="ui-link" href={`?screen=${screen.id}${frameTheme}`}>
                    open
                  </a>
                </span>
                <iframe
                  title={`${screen.title} at ${width} px`}
                  src={`?screen=${screen.id}${frameTheme}`}
                  width={width}
                  height={screen.height}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </Section>
  );
}

/** The whole gallery on one page. */
export function Overview({
  theme,
  onTheme,
}: {
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
}) {
  return (
    <PageShell
      className="g-overview"
      width={1180}
      title="Design gallery"
      subtitle="Extension pages: tokens, components and screens. Development only."
      actions={
        <Segmented
          label="Theme of the page"
          value={theme}
          onChange={onTheme}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      }
    >
      <Tokens />
      <Brand />
      <Controls />
      <Navigation />
      <Surfaces />
      <DataDisplay />
      <Feedback />
      <Screens theme={theme} />
    </PageShell>
  );
}
