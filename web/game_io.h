/* Audio commands address project files by name. The worker never opens a URL. */
EM_JS(int, game_audio, (int command, const char *name, double volume, int loop, int fade), {
  return Module.gameAudio(command, UTF8ToString(name), volume, !!loop, fade);
});

static mrb_value
audio_available(mrb_state *mrb, mrb_value self)
{
  const char *name;
  mrb_get_args(mrb, "z", &name);
  return mrb_bool_value(strlen(name) <= 260 && game_audio(4, name, 0, 0, 0));
}

static mrb_value
audio_command(mrb_state *mrb, mrb_value self)
{
  mrb_int command, fade;
  const char *name;
  mrb_float volume;
  mrb_bool loop;
  mrb_get_args(mrb, "izfbi", &command, &name, &volume, &loop, &fade);
  if (command < 0 || command > 3 || strlen(name) > 260 ||
      !(volume >= 0 && volume <= 1) || fade < 0 || fade > 60000 ||
      !game_audio((int)command, name, volume, loop, (int)fade)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid audio asset, volume or fade");
  }
  return mrb_nil_value();
}

enum { SAVE_LIMIT = 16384 };
EM_JS(int, game_write, (const char *value, int size), {
  return Module.saveGame(HEAPU8.subarray(value, value + size));
});

EM_JS(int, game_read, (char *value, int size), {
  return stringToUTF8(Module.loadGame(), value, size);
});

static mrb_value
save_write(mrb_state *mrb, mrb_value self)
{
  const char *value;
  mrb_int size;
  mrb_get_args(mrb, "s", &value, &size);
  if (size > SAVE_LIMIT || memchr(value, 0, size) || !game_write(value, (int)size)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "GameSave requires UTF-8 text up to 16 KiB without NUL");
  }
  return mrb_true_value();
}

static mrb_value
save_read(mrb_state *mrb, mrb_value self)
{
  char value[SAVE_LIMIT + 1];
  int size = game_read(value, sizeof(value));
  return size ? mrb_str_new(mrb, value, size) : mrb_nil_value();
}

static void
install_game_io(mrb_state *mrb)
{
  struct RClass *sound = mrb_define_module(mrb, "Sound");
  struct RClass *save = mrb_define_module(mrb, "GameSave");
  mrb_define_module_function(mrb, sound, "available?", audio_available, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, sound, "__audio", audio_command, MRB_ARGS_REQ(5));
  mrb_define_module_function(mrb, save, "write", save_write, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, save, "read", save_read, MRB_ARGS_NONE());
  mrb_load_string(mrb,
    "module Sound\n"
    "  def self.play(name, volume=1); __audio(0,name,volume,false,0); end\n"
    "end\n"
    "module Music\n"
    "  def self.play(name, volume=1, loop=true, fade_ms=0); Sound.__audio(1,name,volume,loop,fade_ms); end\n"
    "  def self.volume(level, fade_ms=0); Sound.__audio(2,'',level,false,fade_ms); end\n"
    "  def self.stop(fade_ms=0); Sound.__audio(3,'',0,false,fade_ms); end\n"
    "end\n"
    "module GameSave\n"
    "  def self.clear; write(''); end\n"
    "end\n");
}
