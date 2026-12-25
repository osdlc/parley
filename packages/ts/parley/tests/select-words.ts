/** Select the words of one element in the reading, as a reviewer's drag would, with it a third of the way down. */
export async function selectWords(
  page: { evaluate<T>(fn: string): Promise<T> },
  selector: string,
): Promise<string> {
  return page.evaluate<string>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const l = document.querySelector('#left');
    l.scrollTop += el.getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 3;
    const r = document.createRange(); r.selectNodeContents(el);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return s.toString();
  })()`)
}
