- Make the runtime's multi-worker socket path scale
  Make the runtime's multi-worker socket path scale. The frozen-app server does 31k req/s on 1 thread, 18k on 2 and 40k on 8, where Go does 35k → 95k; even a bare socket echo server scales the same way. Profile the cross-island descriptor waits and socket locks, then measure against Go at 1, 2, 4 and 8.
  Source: [HTTP server in std](byre-app://task/tskidsIE48JXTD?server=https://byre-biggie-davis.tailcecab.ts.net)
- Release consumed async generator payloads
  Release consumed async generator payloads while preserving reader order across local, worker, fallback, exported and nested handles. Cover cursor restoration, reference and boxed values, and check that retained payload counts stay bounded during draining.
  Source: [Async generator retention](byre-app://task/tskY8omUCcykBo?server=https://byre-biggie-davis.tailcecab.ts.net)
- Give host failures specific recovery advice on the Seeds submission page
  Extend the fake six-failure case in service/test/unit/poller.test.ts:226–242 with an owner status-page check for unchanged v1.0.0. During retry show automatic retry. On rejected/host_unavailable explain repository access and requesting reviewer re-arm, without telling the owner to edit tomato.toml. For rejected/manifest_version_mismatch retain the correction and new-tag advice.
  Source: [Seeds end-to-end review](byre-app://task/tskGLOYqmOntgx?server=https://byre-biggie-davis.tailcecab.ts.net)
- Align seed detail API `install` with the public page
  In service/test/unit/seeds-publication.test.ts publish only demo/preview@1.0.0-pre.1 and assert GET /api/v1/seeds/demo/preview and /seeds/demo/preview both give `tomato seed add demo/preview@1.0.0-pre.1`. After signing 1.0.0 expect bare `tomato seed add demo/preview`. After signing yanks for both expect no command on either surface. Document the empty API representation in service/API.md.
  Source: [Seeds end-to-end review](byre-app://task/tskGLOYqmOntgx?server=https://byre-biggie-davis.tailcecab.ts.net)
- Compile the C runtime at the same time as the program on cold builds
  When the compiled runtime is not in the cache (first build after an install or update, or TOMATO_CACHE=off), `tomato build` compiles runtime/tomato_rt.c alone for 3.6 to 5 s before it starts the program's clang jobs (traced on dev/test.tom: runtime 0.3 to 5.1 s, the four parts 5.4 to 11.6 s). Start the runtime compile alongside the program compile in cli_build.tom's link and link_parts and keep the cache key and publish rules of cli_rtcache.tom. Expected: about 4 to 5 s off a cold large debug build and 0.4 to 0.7 s off a cold small one. Measure with TOMATO_CACHE=off, interleaved against main.
  Source: [Make Tomato compilation faster](byre-app://task/tsk5yEO5YRA53M?server=https://byre-biggie-davis.tailcecab.ts.net)
