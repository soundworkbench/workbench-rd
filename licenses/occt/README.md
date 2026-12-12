# CAD parser source inventory

Source CI uses occt-import-js 0.0.23 from the plugin development lock.
The [wrapper commit](https://github.com/kovacsv/occt-import-js/tree/c2148e54b456b571238d35cac037d304053d64b2)
pins [OCCT V7_6_1](https://github.com/Open-Cascade-SAS/OCCT/tree/d2abb6d844231cb8f29be6894440874a4700e4a5).
The native version header identifies 7.6.1. The observed [source archive](https://codeload.github.com/Open-Cascade-SAS/OCCT/tar.gz/d2abb6d844231cb8f29be6894440874a4700e4a5)
SHA-256 was `2715d89a1bc44dfd34dab88f729c445ea93f6b57d6539b0c89614a80ae144a6c`.

| License material | Record |
| --- | --- |
| [Wrapper LGPL 2.1](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/LICENSE.md) | [npm license, LF](occt-import-js.txt) |
| [Native LGPL 2.1](https://github.com/Open-Cascade-SAS/OCCT/blob/d2abb6d844231cb8f29be6894440874a4700e4a5/LICENSE_LGPL_21.txt) | [npm license, LF with one blank line trimmed](occt.txt), upstream SHA-256 `e237fa56668030e928551ddd60f05df5fe957f75eab874bbd017e085ed722e7c` |
| [Open CASCADE exception text](https://github.com/Open-Cascade-SAS/OCCT/blob/d2abb6d844231cb8f29be6894440874a4700e4a5/OCCT_LGPL_EXCEPTION.txt) | Separate upstream file, 663 bytes, SHA-256 `04580a884ea6cea294402649ff7b5cbb167d47462d1340a4ed33e550db10a81b`. Absent from the npm license pair. Obtain the full text and verify before any redistribution review. |

The [workflow](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/.github/workflows/wasm_build.yml)
declares Windows 2022, submodules and Node 18.x. The [setup script](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/tools/setup_emscripten_win.bat)
selects Emscripten 3.1.69 and MinGW 7.1.0. The [build script](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/tools/build_wasm_win.bat)
runs emcmake, CMake, Unix Makefiles and Release. [CMake](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/CMakeLists.txt)
selects wrapper and native sources, size optimization, WASM exceptions, modularization and memory growth.

The [distribution helper](https://github.com/kovacsv/occt-import-js/blob/c2148e54b456b571238d35cac037d304053d64b2/tools/build_wasm_win_dist.bat)
copies prebuilt files. No build attestation or reproducible rebuild has linked the exact binaries to this recipe.
The npm JS and WASM SHA-256 values are respectively
`3fb44ce11d00611f9b3f3c5775d520ebab48930c1f08279b7b1316f05f0d3379`
and `33391fc9d94ea5c869a6718488bf0a9a464222bac9bdc764dfe1690cef281952`.
Neither file belongs in the source tree or smoke package. Distribution remains disabled.
