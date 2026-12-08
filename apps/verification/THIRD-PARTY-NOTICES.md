# Third-party notices — verification service

## @jsquash/jpeg 1.6.0

- Package: https://www.npmjs.com/package/@jsquash/jpeg
- Source: https://github.com/jamsinclair/jSquash/tree/main/packages/jpeg
- Package license: Apache-2.0
- Decoder codec: MozJPEG 3.3.1, compiled to WebAssembly
- Codec licensing: the upstream package includes codec notices for the Independent JPEG Group (IJG), the modified 3-clause BSD license and the zlib license. The complete upstream codec notice is shipped in the installed package at `node_modules/@jsquash/jpeg/codec/LICENSE.codec.md`.

This software is based in part on the work of the Independent JPEG Group.

The decoder is used only in the disposable, no-network MTS evidence-parser process. It is not used to determine document authenticity, detect malware, perform face matching or establish liveness.

Retain the package's Apache-2.0 license and codec notice whenever the dependency is redistributed. Review the upstream notices again before changing the pinned package version.
