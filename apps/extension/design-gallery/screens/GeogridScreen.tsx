import { useState } from 'react';
import {
  Button,
  CostEstimate,
  DataTable,
  Field,
  GlassCard,
  Icon,
  Input,
  RankLegend,
  RankPin,
  Section,
  Segmented,
  Select,
  Stat,
  StatGrid,
  type DataTableColumn,
} from '@/components/ui';
import { competitors, gridRanks } from '../data';
import { GridMapMock } from './GridMapMock';

type Competitor = (typeof competitors)[number];

const COLUMNS: ReadonlyArray<DataTableColumn<Competitor>> = [
  {
    id: 'rank',
    header: '#',
    width: 36,
    cell: (row) => <RankPin rank={Math.round(row.avgRank)} size={20} />,
  },
  { id: 'name', header: 'Business', rowHeader: true, cell: (row) => row.name },
  { id: 'avg', header: 'Avg.', numeric: true, cell: (row) => row.avgRank.toFixed(1) },
  { id: 'top3', header: 'Top 3', numeric: true, cell: (row) => `${row.top3}%` },
];

export function GeogridToolbar() {
  return (
    <>
      <Button size="sm" variant="ghost" iconStart={<Icon name="printer" size={14} />}>
        Report (PDF)
      </Button>
      <Button size="sm" iconStart={<Icon name="history" size={14} />}>
        Save to history
      </Button>
    </>
  );
}

/** The Geogrid tab: the scan form and a finished 7 x 7 scan. */
export function GeogridScreen() {
  const [grid, setGrid] = useState<'5' | '7' | '9'>('7');
  const [mode, setMode] = useState<'live' | 'economy'>('live');
  const points = Number(grid) ** 2;
  const unit = mode === 'live' ? 0.002 : 0.0006;

  return (
    <>
      <Section title="New scan" description="Ranks for one keyword on a grid around the profile.">
        <GlassCard as="form" className="grid gap-3" onSubmit={(event) => event.preventDefault()}>
          <Field label="Keyword" required>
            <Input defaultValue="dentist near me" start={<Icon name="search" size={14} />} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Coverage radius">
              <Select defaultValue="3">
                {[1, 2, 3, 5, 8, 10, 15, 20].map((miles) => (
                  <option key={miles} value={miles}>
                    {miles} mi
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Grid size" group>
              <Segmented
                label="Grid size"
                value={grid}
                onChange={setGrid}
                options={[
                  { value: '5', label: '5×5' },
                  { value: '7', label: '7×7' },
                  { value: '9', label: '9×9' },
                ]}
              />
            </Field>
          </div>
          <Field
            label="Mode"
            group
            hint={
              mode === 'live'
                ? 'Live: results in about a minute.'
                : 'Economy: queued, cheaper, ready in a few minutes.'
            }
          >
            <Segmented
              label="Mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'live', label: 'Live' },
                { value: 'economy', label: 'Economy' },
              ]}
            />
          </Field>
          <CostEstimate
            estimated={points * unit}
            detail={
              <span className="ui-num">
                {points} points × ${unit}
              </span>
            }
          />
          <Button variant="primary" size="lg" block type="submit" iconStart={<Icon name="play" />}>
            Run scan
          </Button>
        </GlassCard>
      </Section>

      <Section title="Result" description="dentist near me · 7×7 · 3 mi · 2 minutes ago">
        <StatGrid>
          <Stat
            label="Avg. rank"
            value="6.9"
            delta={{ value: '0.8', trend: 'up', label: 'Improved by' }}
            hint="vs. last scan"
          />
          <Stat label="ATRP" value="7.6" hint="49 points" />
          <Stat label="SoLV" value="27" unit="%" hint="top 3 share" />
        </StatGrid>
        <GlassCard className="grid gap-2">
          <GridMapMock
            ranks={gridRanks}
            label="Rank at each of the 49 points of the grid. The table below lists the averages."
          />
          <RankLegend />
        </GlassCard>
        <CostEstimate
          estimated={0.098}
          actual={0.0964}
          detail="Charged by DataForSEO to your account."
        />
      </Section>

      <Section title="Top competitors" description="Averages over the 49 points.">
        <DataTable
          caption="Top competitors by average rank"
          columns={COLUMNS}
          rows={competitors}
          getRowKey={(row) => row.name}
          isHighlighted={(row) => Boolean(row.own)}
        />
      </Section>
    </>
  );
}
