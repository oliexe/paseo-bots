# Changelog

Release Please writes this file from conventional commit messages (`feat:`, `fix:`, `perf:`, `docs:`).

## [0.6.2](https://github.com/oliexe/paseo-bots/compare/v0.6.1...v0.6.2) (2026-12-16)


### Bug fixes

* make provider, model and other long selects scrollable on desktop and mobile ([#64](https://github.com/oliexe/paseo-bots/issues/64)) ([b7bf6a3](https://github.com/oliexe/paseo-bots/commit/b7bf6a37a05adbdfacb845de9ebc34da5829ca6f))
* prevent sidebar blank flash when switching bot chats ([#63](https://github.com/oliexe/paseo-bots/issues/63)) ([0262f86](https://github.com/oliexe/paseo-bots/commit/0262f862820e7a51a3ce481f8949e73599bb2ecf))

## [0.6.1](https://github.com/oliexe/paseo-bots/compare/v0.6.0...v0.6.1) (2026-12-16)


### Bug fixes

* autocomplete inline skill slash commands in the bot composer ([#53](https://github.com/oliexe/paseo-bots/issues/53)) ([bd9ebb8](https://github.com/oliexe/paseo-bots/commit/bd9ebb8870b790a4cb970be362481c0704d7915f))
* name the model "Default" resolves to and flag providers without one ([#60](https://github.com/oliexe/paseo-bots/issues/60)) ([6a8c796](https://github.com/oliexe/paseo-bots/commit/6a8c7962f03058022e3fee29008d943669cd6643)), closes [#55](https://github.com/oliexe/paseo-bots/issues/55)
* open web bot chats directly at the bottom without top-to-bottom scroll flash ([#59](https://github.com/oliexe/paseo-bots/issues/59)) ([306da8a](https://github.com/oliexe/paseo-bots/commit/306da8ad16b633d4f6755006b77e03a513c34b2e))

## [0.6.0](https://github.com/oliexe/paseo-bots/compare/v0.5.2...v0.6.0) (2026-12-15)


### Features

* auto-rename bot chats with a light model or local CLI ([#43](https://github.com/oliexe/paseo-bots/issues/43)) ([85099f8](https://github.com/oliexe/paseo-bots/commit/85099f8afabe1514edb5174a29bd2478703e12d5))
* support Paseo client slash commands in bot composer ([#42](https://github.com/oliexe/paseo-bots/issues/42)) ([43cda24](https://github.com/oliexe/paseo-bots/commit/43cda2499be717d20f0384af4dffad485f6f464c))


### Bug fixes

* allow auto-summarize for unlabeled bot workspace chats ([#50](https://github.com/oliexe/paseo-bots/issues/50)) ([31de4f7](https://github.com/oliexe/paseo-bots/commit/31de4f780039a6a6ea952c9a2d8ea74c8b7112a5))
* make bot handoff notifications one-shot and suppress inline duplicates ([#49](https://github.com/oliexe/paseo-bots/issues/49)) ([210bc29](https://github.com/oliexe/paseo-bots/commit/210bc29d642049451c9c60c82ff48d117969fd3e))
* pass PASEO_PASSWORD to the plugin's own daemon connections ([#51](https://github.com/oliexe/paseo-bots/issues/51)) ([c7984d3](https://github.com/oliexe/paseo-bots/commit/c7984d3abbd60ab50d6322ede55bf63b14579c03)), closes [#48](https://github.com/oliexe/paseo-bots/issues/48)

## [0.5.2](https://github.com/oliexe/paseo-bots/compare/v0.5.1...v0.5.2) (2026-12-15)


### Bug fixes

* include unlabeled chats created in a bot's workspace ([#39](https://github.com/oliexe/paseo-bots/issues/39)) ([bc0ce1e](https://github.com/oliexe/paseo-bots/commit/bc0ce1e6ffd629dcf9b67c0868337b170cf1241e))
* prevent blank or missing chat text on web and rapid streams ([#40](https://github.com/oliexe/paseo-bots/issues/40)) ([7649c15](https://github.com/oliexe/paseo-bots/commit/7649c1544d67ba503bb612c2c943e663cb30e54a))
* show other plugins' timeline cards in bot chats instead of dropping them ([#46](https://github.com/oliexe/paseo-bots/issues/46)) ([fe1b2c1](https://github.com/oliexe/paseo-bots/commit/fe1b2c13a921d6f8098296f2c3a82a09a5a885fa)), closes [#38](https://github.com/oliexe/paseo-bots/issues/38)

## [0.5.1](https://github.com/oliexe/paseo-bots/compare/v0.5.0...v0.5.1) (2026-12-15)


### Bug fixes

* keep bot chats live when the host stops sending timeline events ([#36](https://github.com/oliexe/paseo-bots/issues/36)) ([549a435](https://github.com/oliexe/paseo-bots/commit/549a435af3696ae9207c934214c9a1722cc8a1c2)), closes [#35](https://github.com/oliexe/paseo-bots/issues/35)

## [0.5.0](https://github.com/oliexe/paseo-bots/compare/v0.4.1...v0.5.0) (2026-12-13)


### Features

* bigger, more vivid blobs, and listing images that star them ([8d27d39](https://github.com/oliexe/paseo-bots/commit/8d27d3955993622309ec2a2c0849698df2bf955f))
* blob avatars, the default picture for new bots ([5cd79fb](https://github.com/oliexe/paseo-bots/commit/5cd79fbec862b227d8ec3449abe09a43bb643a8c))
* five more avatar styles in the blob family ([663c71e](https://github.com/oliexe/paseo-bots/commit/663c71e4b170696a76b6f0d331ad1cc49819c72d))
* phone, foldable and tablet layouts follow Paseo's own structure ([80f2765](https://github.com/oliexe/paseo-bots/commit/80f27659f5167aaeecc65c30a42e08c2e322e776))


### Documentation

* hero listing image with a floating swarm of bots ([ed8b455](https://github.com/oliexe/paseo-bots/commit/ed8b4555b1655386a9a55f4f3bcafaa54510fc64))
* listing images carry Paseo's butterfly mark with "Bots" ([db58790](https://github.com/oliexe/paseo-bots/commit/db587908e94784da4ce9bec7661e8fb73ce116b2))
* Paseo mark with "Bots" above the hero headline ([321cbf8](https://github.com/oliexe/paseo-bots/commit/321cbf8e6c302f9f18f700867b4472d32b536ad3))
* shorter README usage, one short section per feature ([c448e01](https://github.com/oliexe/paseo-bots/commit/c448e012bf5211b747e4511e7d45d6446e9ed2f5))
* zh-CN overview, overview wording, npm description matches manifest ([7121764](https://github.com/oliexe/paseo-bots/commit/712176454789e5f4c027ea658fa0e914f377f897))

## [0.4.1](https://github.com/oliexe/paseo-bots/compare/v0.4.0...v0.4.1) (2026-12-13)

### Features

* plugin icon uses the sidebar's Bot glyph on slate ([fb86562](https://github.com/oliexe/paseo-bots/commit/fb86562))
* listing icon and promo images for the plugin page ([1217e50](https://github.com/oliexe/paseo-bots/commit/1217e50))
* connected apps listing frame from the Composio catalog ([c2f7297](https://github.com/oliexe/paseo-bots/commit/c2f7297))

## [0.4.0](https://github.com/oliexe/paseo-bots/compare/v0.3.1...v0.4.0) (2026-12-13)

### Features

* Simplified Chinese UI, e2e walkthrough, docs for the new features ([526b02d](https://github.com/oliexe/paseo-bots/commit/526b02d))
* follow Paseo's app language, with Simplified Chinese for navigation ([ac179a0](https://github.com/oliexe/paseo-bots/commit/ac179a0))
* rename chats, clear their dot, notify, visible chats, sidebar pins ([e624545](https://github.com/oliexe/paseo-bots/commit/e624545))
* let a bot opt out of the memory section ([af414c5](https://github.com/oliexe/paseo-bots/commit/af414c5))

### Bug fixes

* apply a proposal that deletes a bot when there are no bookmarks ([5e63680](https://github.com/oliexe/paseo-bots/commit/5e63680))
* polish chat settings, kebab scrim on selected rows, log reply notifications ([1dc24ea](https://github.com/oliexe/paseo-bots/commit/1dc24ea))
* show a chat's history at once when switching back to it ([bdfa879](https://github.com/oliexe/paseo-bots/commit/bdfa879))
* render `ui` and `app` cards in bot chats ([c0e168e](https://github.com/oliexe/paseo-bots/commit/c0e168e))
* don't call MEMORY.md loaded while memory is off ([7d855bd](https://github.com/oliexe/paseo-bots/commit/7d855bd))
* recognise OMP's bridged MCP tool names ([8107fe3](https://github.com/oliexe/paseo-bots/commit/8107fe3))
* distinguish chat activity from viewing metadata ([90a9cd2](https://github.com/oliexe/paseo-bots/commit/90a9cd2))
* preserve sidebar position across chat navigation ([f20836b](https://github.com/oliexe/paseo-bots/commit/f20836b))
