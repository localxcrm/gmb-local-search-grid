import { RankLegend, RankPin } from '@/components/ui';
import { business, competitors, gridRanks } from '../data';
import { GridMapMock } from './GridMapMock';

/** A sample of the PDF report, built on the `ui-report` classes of src/styles/print.css. */
export function ReportScreen() {
  return (
    <article className="ui-report" data-theme="light">
      <header className="ui-report__header">
        <div>
          <h1 className="ui-report__title">Geogrid report</h1>
          <p className="ui-report__subtitle">{business.name} · “dentist near me”</p>
        </div>
        <p className="ui-report__meta">
          7×7 grid · 3 mi radius
          <br />
          18 Nov 2026, 14:32
        </p>
      </header>

      <div className="ui-report__kpis">
        {[
          ['Avg. rank', '6.9'],
          ['ATRP', '7.6'],
          ['SoLV', '27%'],
          ['Points found', '45 / 49'],
        ].map(([label, value]) => (
          <div key={label} className="ui-report__kpi">
            <div className="ui-report__kpi-label">{label}</div>
            <div className="ui-report__kpi-value">{value}</div>
          </div>
        ))}
      </div>

      <h2>Rank by point</h2>
      <figure className="ui-report__figure">
        <GridMapMock ranks={gridRanks} label="Rank at each of the 49 points of the grid." />
        <figcaption>
          <RankLegend />
        </figcaption>
      </figure>

      <h2>Top competitors</h2>
      <table>
        <caption>Averages over the 49 points of the grid.</caption>
        <thead>
          <tr>
            <th scope="col">Band</th>
            <th scope="col">Business</th>
            <th scope="col" data-numeric="">
              Avg. rank
            </th>
            <th scope="col" data-numeric="">
              Top 3
            </th>
            <th scope="col" data-numeric="">
              Found
            </th>
          </tr>
        </thead>
        <tbody>
          {competitors.map((row) => (
            <tr key={row.name}>
              <td>
                <RankPin rank={Math.round(row.avgRank)} size={18} />
              </td>
              <th scope="row">{row.name}</th>
              <td data-numeric="">{row.avgRank.toFixed(1)}</td>
              <td data-numeric="">{row.top3}%</td>
              <td data-numeric="">{row.found} / 49</td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="ui-report__footer">
        Generated on this device from a scan paid with the owner’s own DataForSEO key. Not
        affiliated with, endorsed or sponsored by Google LLC.
      </footer>
    </article>
  );
}
