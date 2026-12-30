// The lessons of the two FTO guides in Learn. Every example is a position from which `moves` solves the puzzle.

import { ftoAlgToCubing, invertFtoAlg } from "../cube/ftoEngine.js";
import { FTO_WHITE_BACK_LEFT, FTO_YELLOW_TOP, cubossCases, makeFtoAlg } from "./ftoData.js";

/** A lesson card in the shape that renderTutorialStepSectionsHtml() reads. */
function lesson(stage, stageLabel, { id, title, description, moves, turn = FTO_YELLOW_TOP, hold = "corner", badge = "" }) {
  const alg = makeFtoAlg(id, moves, { hold });
  return {
    id: `fto-guide-${id}`,
    stage,
    stageLabel,
    title,
    description,
    algName: badge,
    setupBefore: [turn, ftoAlgToCubing(invertFtoAlg(alg.alg))].filter(Boolean).join(" "),
    moves: alg.alg,
    displayMoves: alg.display,
    labels: alg.labels,
    moveCount: alg.moveCount,
    view: { hold: alg.hold, cameraLongitude: alg.cameraLongitude }
  };
}

const section = (stage, label, lessons) => lessons.map(entry => lesson(stage, label, entry));

const cubossCase = id => {
  const c = cubossCases.find(entry => entry.id === `fto-cuboss-${id}`);
  return { id: `cuboss-${id}`, title: c.name, description: c.description, moves: c.algs[0].display, hold: c.algs[0].hold };
};

export const CUBOSS_LESSONS = [
  ...section("first-layer", "1. First layer", [
    {
      id: "cuboss-white-edges",
      title: "Three white edges",
      turn: "",
      moves: "L R' U B'",
      badge: "No algorithm",
      description: "Hold white on top. Put the three white edges around the white face so that red, purple and blue follow each other clockwise. An FTO has no fixed centres, so this order is what counts. Ignore the triangles until the last step."
    },
    {
      id: "cuboss-white-corner-1",
      title: "White corners: straight down",
      moves: "U' R",
      badge: "No algorithm",
      description: "Turn the puzzle over, so that white is at the bottom. Compare the other colours of a white corner with the white edges to see where it belongs. Turn the top until the corner has a straight path down, then one turn puts it in."
    },
    {
      id: "cuboss-white-corner-2",
      title: "White corners: from the other side",
      moves: "U R'",
      badge: "No algorithm",
      description: "If white would point to the side after that turn, turn the top once more and bring the corner down from the other side. Done when all three white corners and edges fit; the triangles may still be wrong."
    }
  ]),
  ...section("middle", "2. Middle edges", [
    {
      ...cubossCase("edge-right"),
      title: "Edge to the right",
      description: "Take a top edge without yellow and hold it with an edge of the puzzle in front of you. Match its front colour with the face below. The other colour belongs on the right: turn the top the opposite way, do the right trigger, make a small turn so that a corner is in front, and do the left trigger."
    },
    {
      ...cubossCase("edge-left"),
      title: "Edge to the left",
      description: "The mirror image, for when the other colour belongs on the left. There are six middle edges. If every top edge has yellow and the middle is still wrong, insert any edge in the wrong place: that pushes the middle edge out."
    }
  ]),
  ...section("last-layer", "3. Last layer: corners and edges", [
    {
      ...cubossCase("corner-flip"),
      title: "Top corners: sledge",
      description: "Either no corner or two corners have yellow on the side. Hold those two on the right with a corner in front, and do the sledge. Then turn the top until all three corners match."
    },
    {
      ...cubossCase("edges-ccw"),
      title: "Top edges: anticlockwise",
      description: "With the corners done, the three top edges either fit or move in a circle. This moves them anticlockwise and works from every side. If they must move clockwise, do it twice. If only two edges look swapped, the white edges of the first step are in the wrong order."
    }
  ]),
  ...section("triangles", "4. Triangles", [
    {
      ...cubossCase("swap"),
      title: "The swap",
      description: "One algorithm for everything that is left. It exchanges the bottom triangle in front with the upper right triangle of the front face. Choose the front so that the bottom triangle belongs on it, and turn the target to the upper right with a setup turn where you need one."
    },
    {
      id: "cuboss-swap-setup",
      title: "The swap with a setup turn",
      hold: "edge",
      moves: "(F') R U' Rs' U R' U' Rs U (F)",
      description: "The setup turn (here F') brings the triangle you want to the upper right. Do the swap, then undo the setup turn. Turn the puzzle about its bottom face for the next triangle; when the bottom is one colour, put another face at the bottom. Look for swaps that solve two triangles at once. If there is none, solve one."
    }
  ]),
  ...section("faster", "5. Get faster (second Cuboss video)", [
    {
      id: "cuboss-keyhole-1",
      title: "Keyhole: first middle edge",
      moves: "R'",
      badge: "Keyhole",
      description: "Leave one white corner out. With its gap below the slot, one turn puts a middle edge in. Four of the six middle edges go in like this instead of with eight turns each. Start at the back and go on anticlockwise: the next edge has the colour that the last one ended with. Turn the bottom to bring hidden edges up to the top, then turn it back."
    },
    {
      id: "cuboss-keyhole-2",
      title: "Keyhole: second edge beside it",
      moves: "R U R'",
      badge: "Keyhole",
      description: "The second edge would push the first one out. Turn the finished edge out of the way, bring the new edge above its slot with U, and turn both back in. After two edges turn the upper two layers together (Uw) to reach the next pair of slots, and again after four."
    },
    {
      id: "cuboss-f2l",
      title: "Last corner with the last two edges",
      moves: "R' U' R' U' R",
      badge: "Pair",
      description: "The missing white corner and the last two middle edges go in together. Hide the corner (R'), put its edge beside it (U') and bring the corner back: that makes a pair. The second edge drops into the open slot as the pair goes down. Here the turn back and the next turn join into one R'."
    },
    {
      id: "cuboss-f2l-mirror",
      title: "The same on the left",
      moves: "L U L U L'",
      badge: "Pair",
      description: "The mirror image, for when the gap is on the left."
    },
    { ...cubossCase("edges-cw"), description: "The first edge algorithm in reverse, so that you never have to do it twice." },
    ...["left-ccw", "left-cw", "right-cw", "right-ccw", "back-right", "back-left"].map(cubossCase)
  ])
];

const S = "R' L R L'";
const H = "R B' R' B";

export const BENCISCO_LESSONS = [
  ...section("centres", "1. Centres", [
    {
      id: "bencisco-first-centre",
      title: "First centre",
      turn: "",
      moves: "L U' R",
      badge: "6–8 turns",
      description: "Build one centre: the three edges and three triangles of one face, here white. Make a large trapezoid (two edges with a triangle between them) and a small one (an edge with two triangles). The last turn joins them. Check the order of the side colours, because an FTO has no fixed centres."
    },
    {
      id: "bencisco-first-triples",
      title: "First two triples",
      turn: FTO_WHITE_BACK_LEFT,
      moves: "R' F",
      badge: "10–15 turns",
      description: "Hold the finished centre at the back left (BL). A triple is a corner with the two triangles beside it. Pair the corner with one triangle in the right layer, then add the other. Put the triple beside the centre with F, U or BR so that its colours match. Leave the third place, next to the top, open."
    },
    {
      id: "bencisco-second-centre",
      title: "Second centre",
      turn: FTO_WHITE_BACK_LEFT,
      moves: "U R U' Rw",
      badge: "Up to 12 turns",
      description: "Turn only R, U and Rw now: they leave the first centre and its two triples alone. Build a large and a small trapezoid again, turn the finished centre so that its colours match, and bring it to the back right (BR) with Rw."
    },
    {
      id: "bencisco-last-two-centres",
      title: "Last two centres",
      turn: FTO_WHITE_BACK_LEFT,
      moves: "R U R'",
      badge: "10 turns or more",
      description: "The last two centres are on U and F. Build a large trapezoid on F and keep it in the slice next to R. Then R opens the gap, U brings the missing pieces, and R' closes it. When one centre is done, so is the other. The L2C set in Learn has a short algorithm for 93 cases."
    },
    {
      id: "bencisco-false-insertion",
      title: "Last two centres: false insertion",
      turn: FTO_WHITE_BACK_LEFT,
      moves: "U R U' R' U' R U R'",
      description: "For when the missing pieces are already together, but putting them in directly would split them."
    }
  ]),
  ...section("flips", "2. Two flips, and the last bottom triple", [
    {
      id: "bencisco-sledge",
      title: "Sledge (S)",
      moves: S,
      description: "Hold white at the bottom and yellow on top. The sledge turns over the two triples on the right and moves the three top triples one place clockwise. It keeps all centres together."
    },
    {
      id: "bencisco-hedge",
      title: "Hedge (H)",
      moves: H,
      description: "The hedge also turns over the two triples on the right, but moves the top triples anticlockwise. Use these two to lift a new pair to the top face, where the next turn of the top cannot split it. Choose the one that does not carry the pair away from where you need it."
    },
    {
      id: "bencisco-bottom-triple",
      title: "Put in the last bottom triple",
      moves: "L R L' R'",
      badge: "12–16 turns in all",
      description: "Pair the last white corner with one triangle by turning the top, lift the pair with a sledge or hedge, and pair the other side. Then put the triple in: L brings out the gap, R brings the triple, L' puts it back, R' restores the right layer. The centres look wrong in between; a turn of the top fixes them later."
    }
  ]),
  ...section("last-three", "3. Last three triples", [
    {
      id: "bencisco-pairs",
      title: "Make the pairs",
      moves: `U ${H} U' ${S}`,
      description: "Only look at yellow or not yellow. U makes a pair, the hedge lifts it to the top, and U' makes the other pairs. After that every corner has the right kind of triangle on both sides, and a sledge finishes this example. If the last loose triangle would land on top beside two finished pairs, first turn a finished pair above it (hedge after U', sledge after U)."
    },
    {
      id: "bencisco-double-flip",
      title: "Corners: turn two over",
      moves: `${H} ${S}`,
      description: "All corners are in their places, but the two at the back show yellow on the side. Hold them there and do a hedge and a sledge."
    },
    {
      id: "bencisco-cycle-1",
      title: "Corners: cycle, first direction",
      moves: "L R' L' R' B' R' B",
      description: "Yellow is on top everywhere and three corners must change places. This is the sledge backwards, then the hedge; the two R turns between them join into one R'."
    },
    {
      id: "bencisco-cycle-2",
      title: "Corners: cycle, other direction",
      moves: "B' R B R L R L'",
      description: "The hedge backwards, then the sledge, with the two R' turns joined into one R. If one sledge or one hedge solves the corners, use only that."
    },
    {
      id: "bencisco-triangle-swap",
      title: "Two triangles left",
      hold: "edge",
      moves: "R U' Rs' U R' U' Rs U",
      description: "The same swap as in the Cuboss method: it exchanges the bottom triangle in front with the upper right one of the front face. Turn the puzzle or use a setup turn until the two are there."
    },
    {
      id: "bencisco-triangle-cycle",
      title: "Three triangles left",
      hold: "edge",
      moves: "U' R U' Rs U R' U' Rs' U'",
      description: "Bottom, back left and back right change places. For the other direction, do U Rs U R U' Rs' U R' U. To solve corners and triangles in one look, go on with the OLP and TCP sets, and later with 1L3T."
    }
  ])
];
