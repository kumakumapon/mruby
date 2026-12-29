// Make ordinary editable assets only when opening the example.
export function routeAssets() {
  const colors = {
    b: '#172440', c: '#187899', t: '#41dfcb', w: '#fff6d9', r: '#ed585d', p: '#ff9974',
    y: '#ffda6a', o: '#ff922f', d: '#1f304b', l: '#315473'
  };
  function sheet(name, ...frames) {
    const canvas = document.createElement('canvas');
    const size = frames[0].length;
    canvas.width = size * frames.length;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    frames.forEach((rows, i) => rows.forEach((row, y) => {
      [...row].forEach((c, x) => {
        if (colors[c]) {
          ctx.fillStyle = colors[c];
          ctx.fillRect(i * size + x, y, 1, 1);
        }
      });
    }));
    return { name, data: canvas.toDataURL().split(',')[1] };
  }
  const ship = [
    '................',
    '......bbbbbb....',
    '.....bwrrrrrb...',
    '....bwrppppprb..',
    '.bb.bwrrrrrrrb..',
    '.brbbwttwwtttrb.',
    '.bprbwttwwtttrb.',
    '.brbbwwwwwwwwb..',
    '.bb..bccccccb...',
    '......bbbbbb....',
    '.......b..b.....',
    '.....bbbyybbb...',
    '....brrbyybrb...',
    '.....brprrrb....',
    '......bbbbb.....',
    '................'
  ];
  const spark = [
    '.....oo.....',
    '.....oy.....',
    '....oyyo....',
    '....oyyo....',
    '..ooywwyoo..',
    'oyyywwwwyyyo',
    'oyyywwwwyyyo',
    '..ooywwyoo..',
    '....oyyo....',
    '....oyyo....',
    '.....yo.....',
    '.....oo.....'
  ];
  const towers = [8, 18, 24].map(height => Array.from({ length: 32 }, (_, y) =>
    Array.from({ length: 32 }, (_, x) => {
      if (x < 4 || x > 27 || y < height) return 'b';
      if (y === height) return 'l';
      if (y > height + 2 && x % 6 < 2 && y % 6 < 3) return x % 5 ? 'y' : 't';
      return x < 19 ? 'd' : 'b';
    }).join('')));
  return [sheet('airship.png', ship, ship.map(row => row.replace('wttwwttt', 'wwttwwtt'))),
    sheet('spark.png', spark), sheet('skyline.png', ...towers)];
}

export const route = {
  id: 'star-route', title: 'Canvas · 星を運ぶ飛行船', graphics: true,
  keywords: 'ゲーム スプライト 素材 アニメーション 当たり判定 スクロール セーブ',
  description: '「新しい作業領域で開く」で PNG 3 枚も追加します。矢印で星を 5 個集めよう。X で判定表示、R でリセット、Q で終了。進捗は星ごとに保存されます。',
  line: 7, variables: ['ship', 'stars', 'score'],
  expected: '夜の街を飛び、星に触れると光の粒が広がります。',
  source: `Screen.open(480, 288)
ship = Sprite.new("airship.png", 16, 16)
ship.scale = 3
ship.animate([0, 1], 10)
stars = [136, 80, 176, 96, 150]
score = (GameSave.read || "0").to_i.clamp(0, 5)
ship.x, ship.y = score * 160 + 48, 108
city = Tilemap.new("skyline.png", 32, 32, [Array.new(36) { |i| (i * i + i / 3) % 3 }])
city.y, city.layer = 226, 0
dust = Particles.new
lights = stars.each_with_index.map do |y, i|
  star = Sprite.new("spark.png")
  star.x, star.y, star.scale = 200 + i * 160, y, 2
  star
end

debug = false
tick = 0
Screen.loop do
  break if Input.pressed?("q")
  debug = !debug if Input.pressed?("x")
  Screen.debug = debug
  if Input.pressed?("r")
    score = 0
    ship.x, ship.y = 48, 108
    GameSave.clear
  end
  ship.vx = Input.down?(:right) ? 3 : Input.down?(:left) ? -3 : 0
  ship.vy = Input.down?(:down) ? 3 : Input.down?(:up) ? -3 : 0
  ship.angle = ship.vy * 3
  ship.update
  ship.x = ship.x.clamp(0, 960)
  ship.y = ship.y.clamp(35, 185)
  Camera.move((ship.x - 140).clamp(0, 550), 0)
  if score < 5 && ship.hit?(lights[score])
    dust.emit(ship.x + 36, ship.y + 24, 32, :gold, 3)
    score += 1
    GameSave.write(score.to_s)
    Sound.available?("coin.wav") ? Sound.play("coin.wav") : Terminal.beep(880, 100)
  end

  Screen.clear("#111931")
  %w[#192344 #273565 #464581 #825389 #c86b85 #fa967d #ffc185].each_with_index do |c, i|
    Screen.rect(0, 38 + i * 27, 480, 28, c)
  end
  38.times do |i|
    Screen.rect((i * 73 - Camera.x / 6) % 480, 38 + (i * 53) % 89, 2, 2, "#ffe8cb")
  end
  Screen.circle(382, 91, 27, "#ffe7b8")
  Screen.circle(374, 99, 5, "#ffce98")
  Screen.circle(389, 81, 3, "#ffce98")
  18.times do |i|
    Screen.circle(i * 36 - Camera.x / 4, 245, 42 + i * 13 % 37, "#59416c")
  end
  city.draw
  lights.each_with_index do |star, i|
    next if i < score
    star.alpha = i == score ? 1 : 0.35
    star.angle = tick % 360
    star.draw
  end
  dust.update.draw
  ship.draw
  Screen.text(debug ? 72 : 14, 9, "STAR ROUTE", "#9ef0e4", 16)
  Screen.text(352, 9, "STARS   #{score} / 5", "#ffda6a", 16)
  Screen.rect(0, 258, 480, 30, "#111931")
  message = score == 5 ? "Delivered!    R  Restart" : "Arrows  Move       X  Inspect       Q  Quit"
  Screen.text(14, 265, message, "#d8e3ff", 14)
  tick += 1
end`
};
