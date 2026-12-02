declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface HeifPixels {
    data: Uint8ClampedArray<ArrayBuffer>;
    width: number;
    height: number;
  }

  interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    display(pixels: HeifPixels, callback: (result: HeifPixels | null) => void): void;
    free(): void;
  }

  class HeifDecoder {
    decoder: unknown;
    decode(bytes: Uint8Array): HeifImage[];
  }

  export default function createLibheif(): {
    HeifDecoder: typeof HeifDecoder;
    heif_context_free(context: unknown): void;
  };
}
