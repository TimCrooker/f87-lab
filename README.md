# F87 Lab

[Play in your browser](https://timcrooker.github.io/f87-lab/) · [Driver guide](https://timcrooker.github.io/f87-lab/Guide.html) · [Model and software credits](CREDITS.md)

A free, independent driving and engineering playground for the 2020 M2 Competition. Explore the assembly, run the S55 and seven-speed M DCT, try the suspension rig, drive Ridgefield and replay instrumented impacts.

Desktop hardware acceleration and WebGL 2 are recommended. The first session downloads about 199 MB. Verified blocks remain on this device when the browser permits local storage. You can also save the ZIP and open M2.html after extracting everything.

The model uses estimated parameters. Results are simulations for exploration, with no predictive safety or performance guarantee.

This is a distribution repository. It contains the game launcher, release pipeline and exported game data. The modeling workspace and reference photographs stay private.


## Links for players

[Garage](https://timcrooker.github.io/f87-lab/) • [Hot lap](https://timcrooker.github.io/f87-lab/?mode=hotlap) • [Drift lap](https://timcrooker.github.io/f87-lab/?mode=drift) • [Inspection](https://timcrooker.github.io/f87-lab/?mode=inspect) • [S55](https://timcrooker.github.io/f87-lab/?mode=engine) • [M DCT](https://timcrooker.github.io/f87-lab/?mode=gearbox) • [Active differential](https://timcrooker.github.io/f87-lab/?mode=differential) • [Suspension](https://timcrooker.github.io/f87-lab/?mode=suspension) • [Crash lab](https://timcrooker.github.io/f87-lab/?mode=crash)

A mode link highlights that mode for the first launch. Players choose when to start the download. Each verified block stays in browser storage. If an update is interrupted, **Play saved version** opens the previous complete installation. **Offline ZIP** produces a standalone copy. Open the extracted M2.html in Chrome.

### [Lap replay](https://timcrooker.github.io/f87-lab/laps.html)

Four dry standing laps, recorded in R089 on the same Stage 1 93 setup, fit in a 2.3 MB page. The garage fetches this page only when you open it. You can use a [direct link to drift 6](https://timcrooker.github.io/f87-lab/laps.html?lap=drift&drift=6) without installing the game.

Switch laps to compare at the same point on the circuit. **Circuit** shows the track and gauges. **Corner view** compares lines and shows the forces on each tire. On a phone, choose **Line** or **Tires**. Use **Control trace** to inspect all 480 samples per second under the 24 Hz recording. **Copy link** saves a link to the selected time.

The traces are simulated. The reaction arrows show forces on the car in its own coordinate system. The timing gap is measured at equal distance around the track. The timestamps at the finish come from the interpolated crossing of the timing beam.

## Releases

The [release workflow](https://github.com/TimCrooker/f87-lab/actions/workflows/release.yml) tests pull requests and pushes to `production`. Publishing runs only for the current production commit. Each deployment uses the artifact that passed the tests. GitHub Pages hosts the whole game. There is no game server, separate installer or player account.

1. Use Node 24, npm and a Chrome installation. Run `npm ci --ignore-scripts` in this directory.
2. For a garage change, edit the files in `web/`. For a new simulator export, replace `web/release.json` and its matching content-addressed `web/blocks/` together. Keep the guide in sync with the archive.
3. Run `npm test` and `npm run build`. The auditor reconstructs the ZIP in order, verifies the archive, viewer, mesh data, notices and release identity, and rejects files outside the distribution list.
4. Run `npm run smoke`. Set `CHROME_BIN` if Chrome is outside `/usr/bin/google-chrome`. The test uses a temporary browser profile. It pauses and resumes an installation, drives the car, cuts network access and opens the engine offline.
5. To reproduce an upgrade between two different game releases, keep the older built site outside `dist/` and run `npm run upgrade -- /path/to/older/dist`. This test interrupts the update, accesses old game data offline, checks the final ZIP digest and proves that unchanged blocks stayed local.
6. Push the reviewed changes to `production`. After deployment the workflow checks HTTPS, the public release identity and sample game blocks. The matching public manifest is at [version.json](https://timcrooker.github.io/f87-lab/version.json).

If a check fails before deployment, the last successful deployment remains live. For a rollback, revert the release change on the production branch and let the same workflow validate the restored snapshot. A post-deploy check failure needs investigation and does not trigger an automatic rollback.

### Cache behavior

Host the build under one stable HTTPS path. The worker is scoped to that path. Its cache key depends on the exact launcher and worker bytes. Installation validates the new shell before activation. Local game manifests are keyed by release, while compressed data blocks are shared across releases by digest. A running game always requests its own version. Relaunch from the garage to pick up an update.
