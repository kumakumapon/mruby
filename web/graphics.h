#include "game.h"

/* The VM can submit drawing primitives, never JS or host object handles. */
EM_JS(int, screen_command, (int op, double x, double y, double a, double b, const char *color, const char *text), {
  return Module.graphics.draw(op, x, y, a, b, UTF8ToString(color), UTF8ToString(text));
});

static mrb_value
screen_draw(mrb_state *mrb, mrb_value self)
{
  mrb_int op;
  mrb_float x, y, a, b;
  const char *color, *text;
  mrb_get_args(mrb, "iffffzz", &op, &x, &y, &a, &b, &color, &text);
  if (op < 0 || op > 5 || strlen(color) > 32 || strlen(text) > 4096 ||
      !screen_command((int)op, x, y, a, b, color, text)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid Screen size, coordinates, color or text");
  }
  return mrb_nil_value();
}

EM_ASYNC_JS(int, screen_png, (double x, double y, const char *data, double scale), {
  return await Module.graphics.image(x, y, UTF8ToString(data), scale);
});

static mrb_value
screen_image(mrb_state *mrb, mrb_value self)
{
  mrb_float x, y, scale = 1;
  const char *data;
  mrb_get_args(mrb, "ffz|f", &x, &y, &data, &scale);
  if (strlen(data) > 131072 || !screen_png(x, y, data, scale)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid Screen.image PNG, coordinates or scale");
  }
  return mrb_nil_value();
}

static void
install_graphics(mrb_state *mrb)
{
  struct RClass *screen = mrb_define_module(mrb, "Screen");
  mrb_define_module_function(mrb, screen, "__draw", screen_draw, MRB_ARGS_REQ(7));
  mrb_define_module_function(mrb, screen, "image", screen_image, MRB_ARGS_ARG(3, 1));
  mrb_load_string(mrb,
    "module Screen\n"
    "  def self.width; @width || 640; end\n"
    "  def self.height; @height || 480; end\n"
    "  def self.open(w=640,h=480)\n"
    "    __draw(0,w,h,0,0,'black','')\n"
    "    @width, @height = w, h\n"
    "    nil\n"
    "  end\n"
    "  def self.clear(c=:black); __draw(1,0,0,0,0,c.to_s,''); end\n"
    "  def self.rect(x,y,w,h,c); __draw(2,x,y,w,h,c.to_s,''); end\n"
    "  def self.circle(x,y,r,c); __draw(3,x,y,r,0,c.to_s,''); end\n"
    "  def self.line(x,y,u,v,c); __draw(4,x,y,u,v,c.to_s,''); end\n"
    "  def self.text(x,y,s,c=:white,size=16); __draw(5,x,y,size,0,c.to_s,s.to_s); end\n"
    "  def self.loop(fps=60)\n"
    "    while true\n"
    "      Terminal.wait_frame(fps)\n"
    "      yield\n"
    "    end\n"
    "  end\n"
    "end\n"
    "module Input\n"
    "  def self.down?(k); Terminal.key_down?(k); end\n"
    "  def self.pressed?(k); Terminal.key_pressed?(k); end\n"
    "  def self.released?(k); Terminal.key_released?(k); end\n"
    "end\n");
  install_game(mrb, screen);
}
