import type { CallRepository, LiveCallStore, PersistenceOutbox } from '../ports';

export class PersistCalls {
  constructor(
    private readonly outbox: PersistenceOutbox,
    private readonly live: Pick<LiveCallStore, 'findByIds'>,
    private readonly repository: CallRepository,
    private readonly batchSize = 500,
  ) {}

  /**
   * At-least-once: markers are acknowledged only after the database write succeeds.
   * Pending calls are ordered by version, so a backlog is drained to stop newer calls starving
   * completed ones. The round cap keeps a single run finite.
   */
  async execute(roundsLeft = 20): Promise<number> {
    const markers = await this.outbox.pending(this.batchSize);
    if (markers.length === 0) return 0;

    await this.repository.saveAll(await this.live.findByIds(markers.map((marker) => marker.id)));
    await this.outbox.acknowledge(markers);

    const backlogRemains = markers.length === this.batchSize && roundsLeft > 1;
    return markers.length + (backlogRemains ? await this.execute(roundsLeft - 1) : 0);
  }
}
