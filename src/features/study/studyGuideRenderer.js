// Study Mode Reference Guide Renderer (3BLD, 3x3 Cross, 2x2 LBL/Ortega/CLL/EG, 4x4 Redux/Yau/Parity, 5x5, 3x3 OH)

import { render3BldGuideHtml } from './bldGuideRenderer.js';

export function renderStudyGuideViewHtml({ currentPuzzle, currentTrackId, track } = {}) {
  if (currentPuzzle === "333bf") {
    return render3BldGuideHtml();
  }

  if ((currentPuzzle === "333" || currentPuzzle === "333oh") && currentTrackId === "cross") {
    return `
      <div class="guide-card-stack">
        <section class="guide-card">
          <h3 class="guide-card-title">⏱️ 1. WCA 15-Second Inspection for Cross</h3>
          <p>World-class 3x3 cubers solve the entire White Cross during inspection without pausing:</p>
          <ol class="guide-list guide-steps">
            <li><strong>0 – 3s (Locate Cross Edges):</strong> Find all 4 white edges (DF, DR, DB, DL). Check their orientations.</li>
            <li><strong>3 – 8s (Plan the Sequence):</strong> Trace your 4-6 moves. Look for opportunities to insert multiple edges with a single move.</li>
            <li><strong>8 – 12s (Cross+1 / First Pair):</strong> Track your first F2L corner-edge pair. Know where it will land after the cross moves.</li>
            <li><strong>12 – 15s (Fingertricks):</strong> Grip the cube and start executing blind with maximum turn speed!</li>
          </ol>
        </section>

        <section class="guide-card">
          <h3 class="guide-card-title">🧭 2. Edge Orientation (EO) Principles</h3>
          <p>An edge is <strong>oriented (good)</strong> if it can be solved into its position using only <code>R, U, L, D</code> moves without requiring <code>F, B</code> turns or cube rotations.</p>
          <ul class="guide-list">
            <li><strong>Top/Bottom edges:</strong> Yellow or White facing U/D = Good.</li>
            <li><strong>Front/Back edges:</strong> Green/Blue facing F/B = Good.</li>
            <li>Solving cross edges while preserving good EO on the remaining edges gives easy, rotationless F2L pairs!</li>
          </ul>
        </section>

        <section class="guide-card">
          <h3 class="guide-card-title">⚡ 3. Cross+1 (First Pair Preservation)</h3>
          <p>Instead of finishing the cross and stopping to search for pairs, plan your first F2L pair during inspection:</p>
          <ul class="guide-list">
            <li><strong>Free Pair in Slot:</strong> Cross moves naturally drop a solved F2L pair into its slot.</li>
            <li><strong>Connected Pair in U:</strong> Cross moves pair a corner and edge in the top layer for an instant 3-move insert.</li>
            <li><strong>Keyhole Technique:</strong> Insert an F2L corner or edge before making your final D-alignment move.</li>
          </ul>
        </section>
      </div>
    `;
  }

  if (currentPuzzle === "222") {
    const caseCount = (track?.cases || []).length;
    const groupCount = (track?.groups || []).length;
    let introCard = '';
    if (currentTrackId === "lbl") {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x1F331; Beginner 2x2 LBL Method (1st Layer + 7 OLL + 2 PLL)</h3>
          <p>The clearest path from beginner 2x2 to sub-6s solves in just <strong>9 intuitive last-layer algorithms</strong>:</p>
          <ol class="guide-list guide-steps">
            <li><strong>1st Layer:</strong> Solve one complete color face <em>with matching side colors</em> (use the <strong>1st Layer</strong> tab to learn fast inserts).</li>
            <li><strong>OLL (7 cases):</strong> Orient all 4 top corners yellow using the 7 Cross-OLLs (Sune, Antisune, H, Pi, U, T, L).</li>
            <li><strong>2-Case PLL (Adj T/J-Perm + Diag Y-Perm):</strong> Look for one matching top-layer bar &rarr; put it on Left and run <strong>T-Perm</strong> or <strong>Jb-Perm</strong>. If no bar exists &rarr; run <strong>Y-Perm</strong> from any angle!</li>
          </ol>
        </section>
      `;
    } else if (currentTrackId === "ortega") {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x26A1; Ortega Method Overview (3 Steps)</h3>
          <p>The <strong>Ortega (Varasano) Method</strong> solves the 2x2 in three fast steps without needing a complete permuted first layer:</p>
          <ol class="guide-list guide-steps">
            <li><strong>1st Face:</strong> Solve any color face (typically in 2&ndash;4 moves) ignoring side permutation.</li>
            <li><strong>OLL:</strong> Orient the opposite face using one of 7 fast OLL cases.</li>
            <li><strong>PBL (Permute Both Layers):</strong> Finish both layers simultaneously using one of the <strong>5 PBL algorithms</strong> (Adj/Adj, Opp/Opp, Adj/Opp, Adj/Solved, Opp/Solved). Use the <strong>Case Grid</strong> or <strong>Grid + 3D</strong> view to star favorite algorithms (★) and customize trigger labels.</li>
          </ol>
        </section>
      `;
    } else if (currentTrackId === "eg1") {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x1F525; EG-1 Overview (${caseCount} Cases &middot; Adjacent Bottom Bar)</h3>
          <p><strong>EG-1</strong> solves the entire rest of the 2x2 in <strong>1 look</strong> after building an adjacent-swapped 1st Face (1 bar on bottom):</p>
          <ul class="guide-list">
            <li><strong>Hold the solved Bottom Bar in Back (DBL+DBR)</strong> so the two swapped bottom corners sit in front (DFL&harr;DFR).</li>
            <li>Each card matches its <strong>CLL counterpart shape</strong> (<code>H, P, U, T, L, S, A</code>) with the <code>D: BAR</code> indicator below the diagram.</li>
            <li>Notice how spotting a 2- or 3-move Adj Bar face in inspection flows straight into 1-look EG-1!</li>
          </ul>
        </section>
      `;
    } else if (currentTrackId === "eg2") {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x26A1; EG-2 Overview (${caseCount} Cases &middot; Diagonal Bottom Swap)</h3>
          <p><strong>EG-2</strong> finishes the cube in <strong>1 look</strong> when your 1st Face has a <strong>diagonal swap</strong> (no bars on D):</p>
          <ul class="guide-list">
            <li>Top-layer recognition mirrors <strong>CLL</strong>, marked with <code>D: DIAG</code> below each card.</li>
            <li><strong>Anti-CLL Trick:</strong> Every EG-2 case also includes an <code>Anti-CLL (CLL + R2 F2 R2)</code> variant alongside faster direct <code>&lt;R, U, F&gt;</code> EG-2 triggers, letting you start solving EG-2 immediately using CLL knowledge!</li>
          </ul>
        </section>
      `;
    } else if (currentTrackId === "cll") {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x1F9E9; CLL Overview (${caseCount} Cases &middot; ${groupCount} Groups)</h3>
          <p><strong>Corners of Last Layer (CLL)</strong> solves the entire top layer in a single algorithm after building a complete 1st layer:</p>
          <ul class="guide-list">
            <li>Cases are organized into <strong>${groupCount} OLL-shape groups</strong> (${(track?.groups || []).map(g => g.replace(/-Group$/, '')).join(', ')}).</li>
            <li>Use <strong>Grid + 3D</strong> to inspect each starting AUF angle, ★ your preferred algorithm, or attach custom trigger/memory labels on any row.</li>
            <li>Combine CLL recognition with <strong>1st Layer Inspection</strong> training to work toward full 1-look 2x2 solves.</li>
          </ul>
        </section>
      `;
    } else {
      introCard = `
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x23F1;&#xFE0F; 2x2 1st Face (Ortega) &amp; 1st Layer (CLL) Fundamentals</h3>
          <p>With full color neutrality, most 2x2 scrambles have a <strong>1st Face (Ortega)</strong> in <strong>4 moves or fewer</strong>, whereas a complete <strong>1st Layer (CLL)</strong> requires matching corner permutation as well.</p>
        </section>
      `;
    }

    return `
      <div class="guide-card-stack">
        ${introCard}
        <div class="guide-grid">
          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F3AF; 1. Move Count Benchmarks</h3>
            <p>On a 2x2, corner permutations and orientations have far fewer states than 3x3:</p>
            <ul class="guide-list">
              <li><strong>1st Face (Ortega):</strong> 99.8% of all scrambles can be solved in <strong>&le; 4 moves</strong> (average optimal: 3.1 moves).</li>
              <li><strong>1st Layer (CLL/LBL):</strong> 95.4% of all scrambles can be solved in <strong>&le; 5 moves</strong> (average optimal: 3.8 moves).</li>
              <li><em>Rule of thumb:</em> If your planned layer takes 6 or more moves, there is almost certainly a 2- or 3-move solution on another face!</li>
            </ul>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F308; 2. Full Color Neutrality (CN)</h3>
            <p>Unlike 3x3 where centers are fixed and cross planning across 6 colors takes months, 2x2 has <strong>no fixed centers</strong>:</p>
            <ul class="guide-list">
              <li>Every face can be built around whichever corner is already oriented or paired.</li>
              <li>Being color neutral means you check 6 colors. On average, at least one color already has a pre-formed 2-piece bar!</li>
              <li>Start by practicing Opposite Neutrality (White + Yellow), then expand to All 6 faces.</li>
            </ul>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x23F1;&#xFE0F; 3. 15-Second WCA Inspection Routine</h3>
            <p>In 2x2, world-class cubers plan the <em>entire 1st layer</em> before making their first move:</p>
            <ol class="guide-list guide-steps">
              <li><strong>0 &ndash; 3s (Scan):</strong> Rotate the cube quickly. Look for already-made 2-corner bars or matching colors on any side.</li>
              <li><strong>3 &ndash; 8s (Select &amp; Trace):</strong> Pick the face with the shortest move count. Locate the remaining 2 corners.</li>
              <li><strong>8 &ndash; 12s (Rehearse Blind):</strong> Visualize every turn in your head. Know where the pieces will land.</li>
              <li><strong>12 &ndash; 15s (Grip):</strong> Place the cube down, set your fingers on your starting grip, and start the timer ready to execute with zero pauses!</li>
            </ol>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F6E0;&#xFE0F; 4. Bar Preservation vs. Direct Insertion</h3>
            <p>Never break an existing 2-piece bar unless it saves moves overall:</p>
            <ul class="guide-list">
              <li><strong>Direct Insertion:</strong> If an isolated corner has its sticker facing the side, use a 3-move trigger like <code>R U R'</code> or <code>F' U' F</code>.</li>
              <li><strong>Sledgehammer (<code>R' F R F'</code>):</strong> When a corner has its target color facing up or needs reorientation, a sledgehammer can insert it while preserving bottom pieces and often orienting top corners!</li>
              <li><strong>Keyhole Technique:</strong> Leave one corner unsolved while you quickly orient the other three, then insert the last corner with a quick trigger.</li>
            </ul>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x26A1; 5. Face vs. Layer (The Ortega Transition)</h3>
            <p>When solving under time pressure:</p>
            <ul class="guide-list">
              <li>If building a complete layer requires awkward rotations or &ge; 5 moves, build a <strong>Face</strong> instead (takes 2&ndash;3 moves)!</li>
              <li>Orient the top with OLL (or any CLL alg), then finish with one of the <strong>5 Ortega PBL algorithms</strong>.</li>
              <li>Once comfortable with Ortega, use the 1st Layer Solver in this app to analyze optimal layer solutions and bridge to 1-look CLL.</li>
            </ul>
          </section>
        </div>
      </div>
    `;
  }

  if (currentPuzzle === "444" && currentTrackId === "methods") {
    return `
      <div class="guide-card-stack">
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x1F9E9; Reduction (Redux) vs. Yau Method</h3>
          <p>Both 4x4 speedcubing methods reduce the 4x4 into a pseudo-3x3 state (6 solved centers + 12 paired edge dedges), then finish with 3x3 F2L &amp; Last Layer + Parity:</p>
          <div class="guide-grid">
            <div>
              <p><strong>Redux (Standard Reduction):</strong></p>
              <ol class="guide-list guide-steps">
                <li><strong>All 6 Centers:</strong> Build 2 opposite centers, then finish all 4 middle-slice centers in sequence using standard color scheme.</li>
                <li><strong>All 12 Edges (Dedges):</strong> Pair edges freely using slice-flip-slice (or Freeslice) with full U/D storage.</li>
                <li><strong>3x3 Stage + Parity:</strong> Solve Cross &rarr; F2L &rarr; OLL (fix OLL parity) &rarr; PLL (fix PLL parity).</li>
              </ol>
            </div>
            <div>
              <p><strong>Yau Method (Main Speedcubing Standard):</strong></p>
              <ol class="guide-list guide-steps">
                <li><strong>First 2 Opposite Centers:</strong> Solve White &amp; Yellow centers (leave 3 slots free around White).</li>
                <li><strong>3 of 4 Cross Edges:</strong> Pair 3 White cross edges and place them around the White center on <code>L</code> (solving 3/4 of your Cross early!).</li>
                <li><strong>Last 4 Centers (L4C):</strong> Hold White on <code>L</code>; solve the remaining 4 centers using only <code>R, Rw, U</code> moves so your 3 cross edges stay intact.</li>
                <li><strong>4th Cross Edge:</strong> Pair the final White cross edge and insert it to complete your Cross on <code>D</code>.</li>
                <li><strong>3-2-3 Last 8 Edges:</strong> Rapidly pair the final 8 edges with zero pauses, then go straight into F2L!</li>
              </ol>
            </div>
          </div>
        </section>

        <div class="guide-grid">
          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F3A8; Center Pairing &amp; BOY Color Scheme</h3>
            <p>Even-layered cubes (4x4, 6x6) have <strong>no fixed physical center caps</strong> &mdash; building two adjacent centers swapped makes the rest of the solve impossible until fixed:</p>
            <ul class="guide-list">
              <li><strong>Standard BOY Color Scheme:</strong> In standard scramble orientation (<strong>White Top, Green Front</strong>), Right is Red, Back is Blue, Left is Orange, Bottom is Yellow.</li>
              <li><strong>With White on Bottom (D) &amp; Yellow on Top (U):</strong> Looking down at Yellow, side centers go clockwise <strong>Green &rarr; Red &rarr; Blue &rarr; Orange</strong>. Quick check: hold <strong>Green Front, White Bottom</strong> &rarr; <strong>Orange is on Right</strong> (or hold Blue Front &rarr; Red is on Right).</li>
              <li><strong>Easy "BOY" Corner Check:</strong> Going clockwise around the Blue&ndash;Orange&ndash;Yellow corner always reads <strong>Blue &rarr; Orange &rarr; Yellow</strong>.</li>
              <li><strong>Opposite First:</strong> Solve 1st center (White/Yellow) with 1x2 bars, then build its opposite face using <code>Rw U2 Rw'</code> / <code>Rw' U2 Rw</code> insertions.</li>
              <li><strong>Last 2 Centers (L2C):</strong> Build 1x2 bars on Top/Front without breaking solved centers: insert bars with <code>Rw U Rw'</code> / <code>Rw U2 Rw'</code>, or fix final single cubies with <code>Rw U Rw' U Rw U2 Rw'</code> (holding target swap on F/U).</li>
            </ul>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F504; Edge Pairing &amp; Flipping Algorithm</h3>
            <p>Every 4x4 edge pair (dedge) consists of 2 wing pieces. Standard Redux pairs them using <strong>Slice &rarr; Insert/Flip &rarr; Slice Back</strong>:</p>
            <ul class="guide-list">
              <li><strong>Flipping Alg:</strong> Flips the Front-Right (FR) dedge in place without disturbing U/D faces: <code>R U R' F R' F' R</code> (or shorter 5-move <code>R F' U R' F</code>).</li>
              <li><strong>Basic Redux Cycle:</strong> Put an unsolved target wing in FR, offset with <code>Uw'</code> to pair a matching piece, replace the solved dedge into <code>U</code> or <code>D</code> with <code>R U R'</code>, then restore centers with <code>Uw</code>.</li>
              <li><strong>Last 2 Edges (L2E):</strong> When only 2 unsolved dedges remain in FR and FL with matching colors facing the same horizontal level (not staggered diagonally), run <code>Uw' (R U R' F R' F' R) Uw</code> to solve both simultaneously!</li>
            </ul>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x26A1; 3-2-3 Edge Pairing (Yau Method)</h3>
            <p>With all 6 centers + 4 D-layer Cross edges solved in <strong>Yau</strong>, only <strong>8 top/middle edges</strong> remain. Pair them in 3 fast cycles with zero rotation hunting:</p>
            <ol class="guide-list guide-steps">
              <li><strong>Initial Offset (<code>Uw'</code>):</strong> Slice the equator once (<code>Uw'</code> or <code>u'</code>).</li>
              <li><strong>First 3 Edges:</strong> Match the front-right bottom wing using the front-left top wing, then insert the next matching edge from <code>U</code> into that open top slot. Repeat around <code>FR &rarr; FL &rarr; BL</code> (<strong>3 dedges</strong>). Slice back <code>Uw</code> &rarr; <strong>3 solved edges!</strong></li>
              <li><strong>Next 2 Edges:</strong> Slice <code>Uw'</code> (to an unsolved pair), feed <strong>2 matching edges</strong> from <code>U</code> into the active slots, then slice back <code>Uw</code> &rarr; <strong>5 total solved edges!</strong></li>
              <li><strong>Final 3 Edges:</strong> Slice <code>Uw'</code>, feed the remaining edges so aligning back solves all remaining wings, and slice <code>Uw</code> &rarr; <strong>all 8 edges solved!</strong></li>
              <li><strong>Cycle Break (2-cycle):</strong> If a chain closes after only 2 edges instead of 3, replace any solved-slot spot with an unsolved edge from <code>U</code> (e.g. <code>R U' R'</code>) and continue pairing.</li>
            </ol>
          </section>

          <section class="guide-card">
            <h3 class="guide-card-title">&#x2696;&#xFE0F; Parity &amp; 4x4 Speedcubing Benchmarks</h3>
            <ul class="guide-list">
              <li><strong>Why 2 OLL Parity Diagrams?</strong> Wide-turn speed algs (like <code>Rw U2 x Rw...</code>) flip <strong>all 4 front top pieces</strong> (<code>UFL, UF dedge, UFR</code>) and swap UL/UR &mdash; great <em>before</em> OLL. Inner-slice Pure Lucas Parity (<code>2R2 B2 U2 2L...</code>) flips <strong>only the 2 UF wings</strong> while keeping all corners intact.</li>
              <li><strong>Parity Probability:</strong> 50% OLL parity, 50% PLL parity, 25% chance of double parity (both in one solve).</li>
              <li><strong>15s Inspection Target:</strong> Plan your entire 1st Center (4&ndash;6 moves) and track 1&ndash;2 pieces of your opposite 2nd Center before starting.</li>
              <li><strong>Target Stage Splits:</strong> Aim roughly for <strong>25% Centers</strong> (L4C lookahead), <strong>35% Cross + 3-2-3 Edges</strong>, and <strong>40% 3x3 Stage + Parity</strong>.</li>
            </ul>
          </section>
        </div>
      </div>
    `;
  }

  if (currentPuzzle === "444") {
    return `
      <div class="guide-card-stack">
        <section class="guide-card">
          <h3 class="guide-card-title">⚖️ 4x4 Parity: 4-Piece Front Flip vs. Pure Dedge Flip</h3>
          <p>Because the 4x4 lacks fixed centers, odd internal slice permutations cause last-layer states <strong>impossible on a 3x3</strong> (50% OLL parity, 50% PLL parity):</p>
          <ul class="guide-list">
            <li><strong>OLL (4-Piece Front Flip):</strong> Fast wide-turn algorithms (<code>Rw U2 x Rw...</code> or wide Lucas <code>Rw2 B2...</code>) flip the entire front row (<strong>UFL corner + UF dedge + UFR corner</strong>) and swap UL/UR. Use right before OLL recognition so OLL/PLL finishes everything cleanly.</li>
            <li><strong>OLL (Pure Single Dedge Flip):</strong> Inner-slice Lucas Parity (<code>2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2</code>) flips <strong>only the 2 middle UF wings</strong> while preserving all 4 corners. Ideal when OLL corners/edges are already solved or recognized.</li>
            <li><strong>PLL Parity (Opposite &amp; Adjacent):</strong> Swaps two opposite dedges (<code>2R2 U2 2R2 Uw2 2R2 Uw2</code>) or two adjacent dedges via Righty setup.</li>
          </ul>
        </section>

        <section class="guide-card">
          <h3 class="guide-card-title">⚡ Turning Technique &amp; Full 4x4 Guides</h3>
          <ul class="guide-list">
            <li><strong>Wide turns (Rw, Lw):</strong> Turn outer two layers together cleanly without locking inner layers.</li>
            <li><strong>Inner slice (2R):</strong> Push inner right slice with ring finger, or execute <code>Rw2 R2</code> equivalent if inner slices catch.</li>
            <li><strong>Want full 4x4 method tutorials?</strong> Open the <strong>4x4 Methods &amp; Guides</strong> tab above for step-by-step Redux vs. Yau, Color Scheme, Center Pairing, Edge Flipping, and 3-2-3 Edge Pairing!</li>
          </ul>
        </section>
      </div>
    `;
  }

  if (currentPuzzle === "555") {
    return `
      <div class="guide-card-stack">
        <section class="guide-card">
          <h3 class="guide-card-title">⚖️ 5x5 Parity &amp; Last Two Edges (L2E)</h3>
          <p>5x5 cubes have true fixed center pieces, which means corner/edge parity like 4x4 PLL parity is <strong>impossible</strong>. However, wing edge pieces during reduction (Last Two Edges) can require parity flips:</p>
          <ul class="guide-list">
            <li><strong>Middle Edge Flip (Lucas Parity):</strong> The middle edge (midge) of the last edge group is inverted. Fixed with <code>Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 3Rw' U2 Rw U2 Rw' U2 Rw'</code>.</li>
            <li><strong>Slice-Flip-Slice:</strong> Slice the inner layer to pair one wing, flip the edge using <code>R U R' F R' F' R</code>, then restore the slice.</li>
          </ul>
        </section>
      </div>
    `;
  }

  if (currentPuzzle === "333oh") {
    return `
      <div class="guide-card-stack">
        <section class="guide-card">
          <h3 class="guide-card-title">📖 ${track?.name || ""} Reference</h3>
          <p>${track?.description || ""}</p>
          <p>Use the <strong>Case Grid</strong> to browse all cases and set your preferred algorithms (★), or test yourself in the <strong>Practice</strong> tab.</p>
        </section>

        <section class="guide-card">
          <h3 class="guide-card-title">✋ 3x3 One-Handed Style &amp; Turning Technique</h3>
          <ul class="guide-list">
            <li><strong>Left Hand (RU) vs. Right Hand (Mirror / z'):</strong> Left-hand OH favors standard <code>&lt;R, U&gt;</code> triggers, while Right-hand OH automatically generates mirrored <code>&lt;L, U&gt;</code> and <code>z'</code> conjugated <code>&lt;U, L&gt;</code> variants.</li>
            <li><strong>Table Abuse:</strong> Brace the cube against the mat/table to execute rapid <code>M</code>, <code>S</code>, and <code>E</code> slices (like <code>M2' U M2' U2 M2' U M2'</code> for H-Perm).</li>
            <li><strong>No Table Abuse (In-Air):</strong> Restricts recommendations to <code>L</code>, <code>R</code>, and <code>U</code> moves with occasional <code>F</code> and <code>D</code> turns, removes slice moves, and converts <code>B</code> turns into an <code>x'</code> rotation + <code>U</code> (e.g. <code>R2 U2 R U2 R2 U2 R2 U2 R U2 R2</code> for H-Perm).</li>
          </ul>
        </section>
      </div>
    `;
  }

  return `
    <div class="guide-card">
      <h3 class="guide-card-title">📖 ${track?.name || ""} Reference</h3>
      <p>${track?.description || ""}</p>
      <p>Use the <strong>Case Grid</strong> to browse all cases and set your preferred algorithms (★), or test yourself in the <strong>Practice</strong> tab.</p>
    </div>
  `;
}
