/* Sprites reference worker-local images by index. The sheet is decoded once
 * during construction, so subsequent draws do not suspend the Ruby VM. */
EM_ASYNC_JS(int, sprite_load, (const char *name), {
  return await Module.graphics.load(UTF8ToString(name));
});

static mrb_value
screen_load_sheet(mrb_state *mrb, mrb_value self)
{
  const char *name;
  mrb_get_args(mrb, "z", &name);
  int info = strlen(name) <= 131072 ? sprite_load(name) : 0;
  if (info < 0) mrb_raise(mrb, E_ARGUMENT_ERROR, "too many sprite sheets (maximum 32)");
  if (!info) mrb_raise(mrb, E_ARGUMENT_ERROR, "missing or invalid sprite PNG (maximum 512 x 512)");
  mrb_value values[] = {
    mrb_int_value(mrb, info >> 20), mrb_int_value(mrb, (info >> 10) & 1023), mrb_int_value(mrb, info & 1023)
  };
  return mrb_ary_new_from_values(mrb, 3, values);
}

EM_JS(int, sprite_command, (int index, double w, double h, double frame, double x, double y, double vx, double vy,
                            double scale, double angle, double alpha, double layer, double cx, double cy, int tile), {
  return Module.graphics.sprite(index, w, h, frame, x, y, vx, vy, scale, angle, alpha, layer, cx, cy, tile);
});

static mrb_value
screen_sprite(mrb_state *mrb, mrb_value self)
{
  mrb_int index;
  mrb_float w, h, frame, x, y, vx, vy, scale, angle, alpha, layer, cx, cy;
  mrb_bool tile;
  mrb_get_args(mrb, "i" "fff" "ffff" "ffff" "ffb", &index, &w, &h, &frame,
               &x, &y, &vx, &vy, &scale, &angle, &alpha, &layer, &cx, &cy, &tile);
  if (index < 0 || index >= 32 ||
      !sprite_command((int)index, w, h, frame, x, y, vx, vy, scale, angle, alpha, layer, cx, cy, tile)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid sprite frame, position, scale, angle, alpha or layer");
  }
  return mrb_nil_value();
}

EM_JS(void, screen_overlay, (int enable), {
  Module.graphics.debug(!!enable);
});

static mrb_value
screen_debug(mrb_state *mrb, mrb_value self)
{
  mrb_bool enable;
  mrb_get_args(mrb, "b", &enable);
  screen_overlay(enable);
  return mrb_bool_value(enable);
}

EM_JS(int, screen_rate, (void), {
  return Module.graphics.fps();
});

static mrb_value
screen_fps(mrb_state *mrb, mrb_value self)
{
  return mrb_int_value(mrb, screen_rate());
}

static void
install_game(mrb_state *mrb, struct RClass *screen)
{
  mrb_define_module_function(mrb, screen, "__sheet", screen_load_sheet, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, screen, "__sprite", screen_sprite, MRB_ARGS_REQ(15));
  mrb_define_module_function(mrb, screen, "debug=", screen_debug, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, screen, "fps", screen_fps, MRB_ARGS_NONE());
  mrb_load_string(mrb,
    "module Camera\n"
    "  def self.x; @x; end\n"
    "  def self.y; @y; end\n"
    "  def self.move(x, y)\n"
    "    @x, @y = x, y\n"
    "  end\n"
    "  def self.scroll(dx, dy)\n"
    "    move(@x + dx, @y + dy)\n"
    "  end\n"
    "  move(0, 0)\n"
    "end\n"
    "\n"
    "class Sprite\n"
    "  attr_accessor :x, :y, :vx, :vy, :layer, :angle, :alpha, :scale\n"
    "  attr_reader :frame, :frames\n"
    "\n"
    "  def initialize(name, w = nil, h = nil)\n"
    "    @index, width, height = Screen.__sheet(name)\n"
    "    @w = w || width\n"
    "    @h = h || height\n"
    "    unless @w.is_a?(Integer) && @h.is_a?(Integer) && @w > 0 && @h > 0 &&\n"
    "           width % @w == 0 && height % @h == 0\n"
    "      raise ArgumentError, 'frame size must divide PNG dimensions'\n"
    "    end\n"
    "    @frames = (width / @w) * (height / @h)\n"
    "    @x = @y = @vx = @vy = @layer = @angle = @frame = 0\n"
    "    @scale = @alpha = 1\n"
    "  end\n"
    "\n"
    "  def width; @w * @scale; end\n"
    "  def height; @h * @scale; end\n"
    "\n"
    "  def frame=(n)\n"
    "    raise ArgumentError, 'invalid frame' unless n.is_a?(Integer) && n >= 0 && n < @frames\n"
    "    @sequence = nil\n"
    "    @frame = n\n"
    "  end\n"
    "\n"
    "  def animate(sequence, ticks = 6)\n"
    "    unless sequence.is_a?(Array) && !sequence.empty? && ticks.is_a?(Integer) && ticks > 0 &&\n"
    "           sequence.all? { |n| n.is_a?(Integer) && n >= 0 && n < @frames }\n"
    "      raise ArgumentError, 'invalid animation'\n"
    "    end\n"
    "    @sequence = sequence.dup\n"
    "    @ticks = ticks\n"
    "    @age = 0\n"
    "    @frame = @sequence[0]\n"
    "    self\n"
    "  end\n"
    "\n"
    "  def update\n"
    "    @x += @vx\n"
    "    @y += @vy\n"
    "    if @sequence\n"
    "      @age = (@age + 1) % (@ticks * @sequence.size)\n"
    "      @frame = @sequence[@age / @ticks]\n"
    "    end\n"
    "    self\n"
    "  end\n"
    "\n"
    "  def hit?(other)\n"
    "    @x < other.x + other.width && other.x < @x + width &&\n"
    "      @y < other.y + other.height && other.y < @y + height\n"
    "  end\n"
    "\n"
    "  def draw\n"
    "    Screen.__sprite(@index, @w, @h, @frame, @x, @y, @vx, @vy, @scale, @angle,\n"
    "                    @alpha, @layer, Camera.x, Camera.y, false)\n"
    "  end\n"
    "end\n"
    "\n"
    "class Tilemap\n"
    "  attr_accessor :x, :y, :layer\n"
    "  attr_reader :cells\n"
    "\n"
    "  def initialize(name, w, h, cells)\n"
    "    @index, width, height = Screen.__sheet(name)\n"
    "    unless w.is_a?(Integer) && h.is_a?(Integer) && w > 0 && h > 0 &&\n"
    "           width % w == 0 && height % h == 0 && cells.is_a?(Array) &&\n"
    "           cells.all? { |row| row.is_a?(Array) }\n"
    "      raise ArgumentError, 'invalid tilemap dimensions or rows'\n"
    "    end\n"
    "    @w, @h, @cells = w, h, cells\n"
    "    @x = @y = 0\n"
    "    @layer = -1\n"
    "  end\n"
    "\n"
    "  def tile_at(x, y)\n"
    "    return nil if x < @x || y < @y\n"
    "    row = @cells[((y - @y) / @h).floor]\n"
    "    row && row[((x - @x) / @w).floor]\n"
    "  end\n"
    "\n"
    "  def draw\n"
    "    cx, cy = Camera.x, Camera.y\n"
    "    first = [0, ((cx - @x) / @w).floor].max\n"
    "    j = [0, ((cy - @y) / @h).floor].max\n"
    "    while j < @cells.size && @y + j * @h < cy + Screen.height\n"
    "      row = @cells[j]\n"
    "      i = first\n"
    "      while i < row.size && @x + i * @w < cx + Screen.width\n"
    "        unless row[i].nil?\n"
    "          Screen.__sprite(@index, @w, @h, row[i], @x + i * @w, @y + j * @h,\n"
    "                          0, 0, 1, 0, 1, @layer, cx, cy, true)\n"
    "        end\n"
    "        i += 1\n"
    "      end\n"
    "      j += 1\n"
    "    end\n"
    "  end\n"
    "end\n"
    "\n"
    "class Particles\n"
    "  def initialize; @dots = []; end\n"
    "  def size; @dots.size; end\n"
    "\n"
    "  def emit(x, y, count = 12, color = :gold, speed = 2, life = 30)\n"
    "    unless count.is_a?(Integer) && count >= 0 && count + size <= 512 &&\n"
    "           life.is_a?(Integer) && life > 0 && speed >= 0\n"
    "      raise ArgumentError, 'invalid particles (maximum 512 per emitter)'\n"
    "    end\n"
    "    count.times do\n"
    "      angle = rand * Math::PI * 2\n"
    "      v = (0.5 + rand * 0.5) * speed\n"
    "      @dots << [x, y, Math.cos(angle) * v, Math.sin(angle) * v, color, life]\n"
    "    end\n"
    "    self\n"
    "  end\n"
    "\n"
    "  def update\n"
    "    @dots.delete_if do |p|\n"
    "      p[0] += p[2]\n"
    "      p[1] += p[3]\n"
    "      p[5] -= 1\n"
    "      p[5] <= 0\n"
    "    end\n"
    "    self\n"
    "  end\n"
    "\n"
    "  def draw\n"
    "    @dots.each { |p| Screen.circle(p[0] - Camera.x, p[1] - Camera.y, 2, p[4]) }\n"
    "  end\n"
    "end\n"
  );
}
