import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGates } from '@/hooks/useGates';
import { contributionView, useBonusContribution } from '@/queries/rewards';

/**
 * How much of a bet counts toward unlocking a locked bonus (`GET /user/bonus-balance/contribution`,
 * the site admin's Wager contribution table). Only while the `bonus` gate is on, and only the rows
 * whose section is on; nothing until the table answers, and nothing on a failed read.
 */
const SHOWN = 12;

export function WagerContribution({ currency = 'USDT' }) {
  const gates = useGates();
  const on = gates.ready && gates.on('bonus');
  const { data } = useBonusContribution({ enabled: on });
  const [all, setAll] = useState(false);

  if (!on || !data) return null;
  const { games, types, providers, minSportsOdds, onlyGames } = contributionView(data, gates.on);
  if (!games.length && !types.length && !providers.length) return null;

  return (
    <section className="grid max-w-[750px] gap-4 rounded-i-sm bg-gohan p-4">
      <div className="grid gap-1">
        <h2 className="font-primary text-xl leading-7 font-medium tracking-normal text-bulma">Wagering contribution</h2>
        <p className="text-sm text-trunks">
          Each bet counts toward unlocking a locked bonus at its game&apos;s ratio. At 10%, a 100 {currency} bet counts 10 {currency}.
        </p>
      </div>

      {games.length > 0 && (
        <Rows heading={onlyGames ? 'Only these games count' : 'Games with their own ratio'}>
          {(all ? games : games.slice(0, SHOWN)).map((game) => (
            <Row key={game.ref} percent={game.percent}>
              <GameName game={game} />
            </Row>
          ))}
        </Rows>
      )}
      {games.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((open) => !open)}
          className="cursor-pointer justify-self-start text-sm text-piccolo underline underline-offset-2"
        >
          {all ? 'Show less' : `Show all ${games.length}`}
        </button>
      )}

      {types.length > 0 && (
        <Rows heading={games.length > 0 ? 'Every other game' : 'By game type'}>
          {types.map((type) => (
            <Row key={type.key} percent={type.percent}>
              {type.label}
            </Row>
          ))}
        </Rows>
      )}

      {providers.length > 0 && (
        <Rows heading="Providers with their own ratio">
          {providers.map((provider) => (
            <Row key={provider.name} percent={provider.percent}>
              <span className="notranslate capitalize">{provider.name}</span>
            </Row>
          ))}
        </Rows>
      )}

      {minSportsOdds && <p className="text-xs text-trunks">Sports bets under odds {minSportsOdds} do not count.</p>}
    </section>
  );
}

function Rows({ heading, children }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-base font-medium text-bulma">{heading}</h3>
      <ul className="grid gap-2 text-sm">{children}</ul>
    </div>
  );
}

function Row({ percent, children }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-i-sm bg-goku px-4 py-2">
      <span className="min-w-0 truncate text-bulma">{children}</span>
      <span className="shrink-0 font-bold text-bulma tabular-nums">{percent}%</span>
    </li>
  );
}

function GameName({ game }) {
  const body = (
    <span className="notranslate flex min-w-0 items-center gap-2">
      {game.image ? (
        <img src={game.image} alt="" loading="lazy" className="size-8 shrink-0 rounded-i-sm object-cover" />
      ) : (
        <span aria-hidden="true" className="size-8 shrink-0 rounded-i-sm bg-beerus" />
      )}
      <span className="min-w-0 truncate">{game.name}</span>
      {game.provider && <span className="hidden shrink-0 text-trunks sm:inline">{game.provider}</span>}
    </span>
  );
  return game.href ? (
    <Link to={game.href} className="block hover:text-piccolo">
      {body}
    </Link>
  ) : (
    body
  );
}
