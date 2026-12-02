# Test3

Source: fork995/Test3 branch test3. Deployment: fork995/Test3, Pages source GitHub Actions. Stable main and existing Test2 legacy Pages from main root are unchanged.

Test3 workflow publishes on pushes to Test3/test3 and checks public Test3/test3 every five minutes (GitHub schedules may be delayed) or on manual dispatch. A changed source SHA is tested and built before replacing Test3's own Pages artifact. source-revision.txt identifies the published revision. No shared publication directory or cross-repository secret. A failed build retains the last working deployment.

UI: compact P1 identity and visible diagnosis; owner/actions/belongings in a disclosure. G1 column 145px, hours 48px, virtual rows from 64px growing with estimated title length; long text remains accessible in details. F1 current patient groups expanded with compact cards; warnings remain visible, complete instructions in Details. E2 vertical status selection and sticky actions. All existing reasons, comments, paint, confirmation steps and write verification retained. The patient home and original stylesheet are unchanged; Test3 styles are scoped.

Sessions use clevervet.mobile.test3.auth-session.v1. Preferences use clevervet.mobile.test3.preferences.v1 and clevervet.mobile.test3.demo-preferences.v1. Test2 keys are not read, migrated or removed. Stay uses the separately installable stay/clevervet-mobile-test3.user.js with independent path, transfer storage and events. Existing Test2 script is unchanged.

Both URLs have Origin https://fork995.github.io, so the backend CORS origin stays the same. Vite base ./ resolves hashed assets under each version. No OAuth redirects, PWA manifest, service worker registration or Cache API are used by this source. External origin-wide service workers are outside this verification.

No real clinical token supplied: authenticated production API calls, actual writes, Stay integration and physical iPhone/Safari require live verification. Automated mocked integration tests cover clinical payloads, restoration and rereads. Both versions use the same backend medical records; isolated browser storage does not duplicate records.

## Version 0.6.0 — audit gaps

The client now supports verified edits of existing patient details (without sending `photo`), a separate five-level severity update, and confirmed create/lock/safe-delete flows for treatment sheets. Every mutation rereads current state before the single write and verifies the server state afterwards; conflicts and unverified outcomes fail closed.

The treatment board includes the infusion-volume report for an explicit local period and the maintenance-infusion parity formula for weights above 20 kg. The formula and its audit source are shown beside the result and are not presented as a universal clinical recommendation. Branch settings add only work-shift start and department creation. A non-blocking WorldTimeAPI clock check uses the audited three-minute threshold and never carries the CleverVet token.

The supported patient, belongings, archive and settings paths are real history routes. GitHub Pages deep links are restored through `404.html`, including a repository base path. Active and archived identifiers are resolved only in their own data sources. Authentication, token/session handling and backend photo upload remain unchanged; photo selection is explicitly a local unsaved preview.


## Patient hero specification

The open patient uses PatientHero.tsx and scoped patientHero.css: 160px cover photo, 24px corner radius, gradient, 32px name, 15px identity/severity, diagnosis, and four actions (information, owner, belongings, refresh). Full diagnosis and administrative actions stay accessible in information. Existing photo editing, belongings service and prescription refresh handlers are reused. CSS object-position can be overridden with --patient-hero-object-position. No patient-home JSX or shared stylesheet/photo implementation changed.

The github-pages environment permits deployment from main only. A verified push to test3 automatically dispatches the main publication workflow with the repository-scoped Actions token. That workflow checks out Test3/test3, repeats verification and publishes the artifact. No source merge into main or Test2 changes are involved. Scheduled checks remain a fallback.
