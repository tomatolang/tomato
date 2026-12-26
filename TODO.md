- Make the runtime's multi-worker socket path scale
  Make the runtime's multi-worker socket path scale. The frozen-app server does 31k req/s on 1 thread, 18k on 2 and 40k on 8, where Go does 35k → 95k; even a bare socket echo server scales the same way. Profile the cross-island descriptor waits and socket locks, then measure against Go at 1, 2, 4 and 8.
  Source: [HTTP server in std](byre-app://task/tskidsIE48JXTD?server=https://byre-biggie-davis.tailcecab.ts.net)
- Narrow std/re's remaining gap to Python on short matches
  After the repeat-one instruction, findall on the 17 MB CSV still trailed Python on both cited patterns: 1.32 s for `[0-9]+\.[0-9][0-9]` against 0.56 s, and 1.39 s for `\d+` against 0.48 s. Those timings come from a loaded server and predate the last step-count fix, so first re-time final release builds (compiled pattern) on a quiet server. Then profile these two workloads to find where the time goes, and fix only the largest cost. Compare instruction counts as well as wall time. Keep every match result exactly as it is now (std/re already differs from Python in a few documented cases, which are not part of this), and do not let any call need more matcher steps than before. Stop after that one fix and report what remains.
  Source: [Regex repeat-one](byre-app://task/tskyj2GDC6UJL9?server=https://byre-biggie-davis.tailcecab.ts.net)
- Release consumed async generator payloads
  Release consumed async generator payloads while preserving reader order across local, worker, fallback, exported and nested handles. Cover cursor restoration, reference and boxed values, and check that retained payload counts stay bounded during draining.
  Source: [Async generator retention](byre-app://task/tskY8omUCcykBo?server=https://byre-biggie-davis.tailcecab.ts.net)
- Give host failures specific recovery advice on the Seeds submission page
  Extend the fake six-failure case in service/test/unit/poller.test.ts:226–242 with an owner status-page check for unchanged v1.0.0. During retry show automatic retry. On rejected/host_unavailable explain repository access and requesting reviewer re-arm, without telling the owner to edit tomato.toml. For rejected/manifest_version_mismatch retain the correction and new-tag advice.
  Source: [Seeds end-to-end review](byre-app://task/tskGLOYqmOntgx?server=https://byre-biggie-davis.tailcecab.ts.net)
- Align seed detail API `install` with the public page
  In service/test/unit/seeds-publication.test.ts publish only demo/preview@1.0.0-pre.1 and assert GET /api/v1/seeds/demo/preview and /seeds/demo/preview both give `tomato seed add demo/preview@1.0.0-pre.1`. After signing 1.0.0 expect bare `tomato seed add demo/preview`. After signing yanks for both expect no command on either surface. Document the empty API representation in service/API.md.
  Source: [Seeds end-to-end review](byre-app://task/tskGLOYqmOntgx?server=https://byre-biggie-davis.tailcecab.ts.net)
