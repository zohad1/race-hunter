import type { Contents, Values } from '@race-hunter/engine';
import { useSession } from '../store.ts';
import styles from './Tables.module.css';

/** The tables at the chosen moment. Changes that are not committed carry their owner's name. */
export default function Tables() {
  const { race, run, at, scenario } = useSession();
  const contents = run.moments[at]?.contents ?? run.start;
  return (
    <section aria-labelledby="tables-title">
      <h2 id="tables-title" className={styles.title}>
        {at >= run.moments.length - 1 ? 'The tables at the end' : 'The tables at this moment'}
      </h2>
      {race.setup.tables.map(({ name, columns }) => (
        <table key={name} className={styles.table}>
          <caption>{name}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.name} scope="col">
                  {column.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(contents[name] ?? []).map((row, i) => (
              <Row key={i} row={row} columns={columns.map((c) => c.name)} names={scenario.names} />
            ))}
            {contents[name]?.length === 0 && (
              <tr>
                <td colSpan={columns.length} className={styles.empty}>
                  empty
                </td>
              </tr>
            )}
          </tbody>
        </table>
      ))}
    </section>
  );
}

function Row({
  row: { now, next, lockedBy },
  columns,
  names,
}: {
  row: Contents[string][number];
  columns: string[];
  names: readonly string[];
}) {
  const note = next
    ? `Only ${names[next.lane]} sees this change`
    : lockedBy === null
      ? null
      : `Locked by ${names[lockedBy]}`;
  const cell = (column: string) => {
    const old = now?.[column];
    const own = (next?.values as Values | null | undefined)?.[column];
    if (!next || own === old) return old;
    return (
      <>
        {old !== undefined && <del>{old}</del>} {own !== undefined && <ins>{own}</ins>}
      </>
    );
  };
  return (
    <>
      <tr data-lane={next?.lane ?? lockedBy ?? undefined}>
        {columns.map((column) => (
          <td key={column}>{cell(column)}</td>
        ))}
      </tr>
      {note && (
        <tr className={styles.note} data-lane={next?.lane ?? lockedBy ?? undefined}>
          <td colSpan={columns.length}>{note}</td>
        </tr>
      )}
    </>
  );
}
