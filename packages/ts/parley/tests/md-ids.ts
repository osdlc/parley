/** Test helper: markdown with the `<!-- parley:item <id> -->` comments taken out, to compare the text alone. */
export const noIds = (md: string): string =>
  md.replace(/ ?<!-- parley:item \S+(?: hash=\w+)? -->/g, '')
