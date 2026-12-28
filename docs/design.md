# Design notes

**Idea:** a race condition is a race. The page is a running track with two lanes, and time runs to the finish line.

- **The blue track** comes from athletics stadiums, such as Berlin's in 2009. It turns red when the rule breaks, so the result can be seen without reading.
- **The steps lean forward** like runners. Yellow is the first person, white the second. A dashed step is somebody who waits.
- **It opens broken.** The first thing you see is a seat sold twice, not an explanation.
- **The same timing stays** when you switch to another fix. That makes it a fair test.
- **Small tracks** show all orders. Red and blue tell at a glance how likely the mistake is.
- **On a phone**, time runs down instead of sideways.

Type: Saira, a condensed sports face, and Martian Mono for the code.

## Access

- Every step is a button. The arrow keys move it, and the focus follows.
- The result is announced to screen readers.
- Colour is never the only sign. The result, waits and refusals are written out.
- Nothing moves by itself, and reduced motion is respected.
