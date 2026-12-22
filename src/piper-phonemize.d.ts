declare module 'piper-phonemize' {
  interface PiperPhonemizeOptions {
    print?: (line: string) => void;
    printErr?: (line: string) => void;
    locateFile?: (path: string, prefix?: string) => string;
  }
  interface PiperPhonemizeModule {
    callMain(args: string[]): void;
  }
  export function createPiperPhonemize(options?: PiperPhonemizeOptions): Promise<PiperPhonemizeModule>;
}
