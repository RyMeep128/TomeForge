declare module 'marked-hbfm' {
  export const hbfm: {
    render(text: string, pageNumber?: number): string;
    validate(text: string): unknown[];
  };
}
