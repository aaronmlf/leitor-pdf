/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module 'tesseract.js/dist/tesseract.esm.min.js' {
  const tesseract: typeof import('tesseract.js')
  export default tesseract
}

declare module '@diffusionstudio/piper-wasm/build/piper_phonemize.js' {
  interface PhonemizerModule {
    callMain(args: string[]): number | undefined
  }
  export default function createPiperPhonemize(options: {
    print: (line: string) => void
    printErr: (line: string) => void
    locateFile: (file: string) => string
    wasmBinary: Uint8Array
    getPreloadedPackage: () => ArrayBuffer
  }): Promise<PhonemizerModule>
}
