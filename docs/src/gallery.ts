/**
 * Every photo on the page: the Unsplash depth collection (https://unsplash.com/collections/fzBbFwm2U9I/depth;
 * credits in public/images/CREDITS.md).
 * Intrinsic sizes avoid layout shift.
 */
export interface Photo {
  src: string
  name: string
  alt: string
  size: readonly [number, number]
}

function photo(name: string, alt: string, width: number, height: number): Photo {
  return {
    src: `/images/${name}.jpg`,
    name: `${name}.jpg`,
    alt,
    size: [width, height],
  }
}

export const photos = {
  'tokyo-street': photo('tokyo-street', 'Cars on a Tokyo street between tall buildings', 1600, 1067),
  'fuji-trains': photo('fuji-trains', 'Blue trains on tracks before Mount Fuji in Fujinomiya', 1600, 2400),
  'temple-path': photo('temple-path', 'A path through a tunnel of red torii gates', 1600, 1067),
  'dolomites-cabin': photo('dolomites-cabin', 'A wooden cabin in a golden meadow below the Dolomites', 1600, 2000),
  'stockholm-metro': photo('stockholm-metro', 'Escalators in a rock tunnel at Rådhuset station, Stockholm', 1600, 1067),
  'sheep': photo('sheep', 'A lamb and a sheep on a grassy hillside', 1600, 1067),
  'boulders': photo('boulders', 'Grey boulders below a snow-capped mountain and pines', 1600, 2400),
  'bench': photo('bench', 'A person on a wooden bench under a tree at golden hour', 1600, 1067),
  'overpass': photo('overpass', 'A curved concrete overpass framing a bare tree', 1600, 2402),
  'train-window': photo('train-window', 'A snowy railway seen through a train window', 1600, 2400),
  'blossoms': photo('blossoms', 'Pale blossoms on a branch against a blue sky', 1600, 2400),
  'hoop': photo('hoop', 'A basketball hoop against a clear sky', 1600, 2400),
  'pour-over': photo('pour-over', 'A barista pouring water over coffee in a café', 1600, 1066),
  'lantern-alley': photo('lantern-alley', 'A narrow alley lit by hanging lanterns', 1600, 2400),
  'umbrellas': photo('umbrellas', 'People with umbrellas crossing a street, in black and white', 1600, 2134),
  'bookstall': photo('bookstall', 'An open-air bookstall with stacked books', 1600, 1067),
  'chrome-spheres': photo('chrome-spheres', 'A cluster of chrome spheres on black', 1600, 2400),
  'fern': photo('fern', 'A fern frond in sunlight against a soft green background', 1600, 2400),
  'living-room': photo('living-room', 'A calm living room with a stove and wooden beams', 1600, 1067),
  'arch-window': photo('arch-window', 'The sea through an arched window in a dark room', 1600, 2400),
  'red-tower': photo('red-tower', 'Looking up at a red stepped apartment tower', 1600, 2131),
  'concrete-tower': photo('concrete-tower', 'A brutalist concrete tower against a blue sky', 1600, 2400),
  'dune-walker': photo('dune-walker', 'A lone walker on a sand dune before hazy mountains', 1600, 2399),
  'hilltop': photo('hilltop', 'A person on a hilltop above hazy valleys', 1600, 2400),
  'fuji-street': photo('fuji-street', 'A town street leading towards Mount Fuji', 1600, 2845),
} satisfies Record<string, Photo>

/** The masonry gallery: every photo, ordered to mix portrait and landscape. */
export const gallery: Photo[] = [
  photos['temple-path'],
  photos['chrome-spheres'],
  photos['lantern-alley'],
  photos.fern,
  photos.sheep,
  photos['living-room'],
  photos.blossoms,
  photos['arch-window'],
  photos['stockholm-metro'],
  photos['red-tower'],
  photos['pour-over'],
  photos['concrete-tower'],
  photos.umbrellas,
  photos['dune-walker'],
  photos['tokyo-street'],
  photos.hilltop,
  photos.bookstall,
  photos['fuji-street'],
  photos['train-window'],
  photos.bench,
  photos.hoop,
  photos['dolomites-cabin'],
  photos.boulders,
  photos['fuji-trains'],
  photos.overpass,
]
