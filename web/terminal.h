/* Only the JSPI build can suspend a Ruby call while the worker receives keys. */
EM_ASYNC_JS(int, terminal_wait, (int ms, int sleep_only, int frame, char *buffer), {
  const key = await Module.waitKey(ms, sleep_only, frame);
  if (key === false) return -1;
  return key ? stringToUTF8(key, buffer, 16) : 0;
});

static mrb_value
terminal_read(mrb_state *mrb, mrb_value self)
{
  mrb_int ms = -1;
  mrb_bool sleep_only = FALSE, frame = FALSE;
  mrb_get_args(mrb, "|ibb", &ms, &sleep_only, &frame);
  if ((frame && ms != 30 && ms != 60) || ms < -1 || ms > 2147483647 || (sleep_only && ms < 0)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid timeout in milliseconds");
  }
  char key[16];
  if (frame && mrb->code_fetch_hook && debugger.mode == DBG_FRAME) {
    if (debugger.frame_seen || frame_ready()) debug_caller(mrb, STOP_FRAME);
    debugger.frame_seen = TRUE;
  }
  int n;
  while ((n = terminal_wait((int)ms, sleep_only, frame, key)) < 0) {
    debug_caller(mrb, STOP_MANUAL);
  }
  return n ? mrb_str_new(mrb, key, n) : mrb_nil_value();
}

EM_JS(int, terminal_key_state, (const char *name, int kind), {
  return Module.keyState(UTF8ToString(name), kind);
});

static mrb_value
terminal_key(mrb_state *mrb, mrb_value self)
{
  const char *name;
  mrb_int kind;
  mrb_get_args(mrb, "zi", &name, &kind);
  return mrb_bool_value(terminal_key_state(name, kind));
}

EM_JS(double, terminal_clock, (void), {
  return Module.elapsed();
});

static mrb_value
terminal_millis(mrb_state *mrb, mrb_value self)
{
  return mrb_int_value(mrb, (mrb_int)terminal_clock());
}

EM_JS(void, terminal_sound, (int hz, int ms), {
  Module.beep(hz, ms);
});

static mrb_value
terminal_beep(mrb_state *mrb, mrb_value self)
{
  mrb_int hz = 440, ms = 80;
  mrb_get_args(mrb, "|ii", &hz, &ms);
  if (hz < 20 || hz > 16000 || ms < 1 || ms > 2000) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid frequency or duration");
  }
  terminal_sound((int)hz, (int)ms);
  return mrb_nil_value();
}

EM_JS(void, terminal_flush, (void), {
  Module.flush();
});

static mrb_value
terminal_refresh(mrb_state *mrb, mrb_value self)
{
  terminal_flush();
  return self;
}

static void
install_terminal(mrb_state *mrb)
{
  struct RClass *term = mrb_define_module(mrb, "Terminal");
  mrb_define_module_function(mrb, term, "read_key", terminal_read, MRB_ARGS_OPT(3));
  mrb_define_module_function(mrb, term, "__key", terminal_key, MRB_ARGS_REQ(2));
  mrb_define_module_function(mrb, term, "millis", terminal_millis, MRB_ARGS_NONE());
  mrb_define_module_function(mrb, term, "beep", terminal_beep, MRB_ARGS_OPT(2));
  mrb_define_module_function(mrb, term, "__flush", terminal_refresh, MRB_ARGS_NONE());
  /* A small stdin adapter for terminal programs. No host descriptors or shell. */
  mrb_load_string(mrb,
    "module Terminal\n"
    "  def self.key_down?(key); __key(key.to_s, 0); end\n"
    "  def self.key_pressed?(key); __key(key.to_s, 1); end\n"
    "  def self.key_released?(key); __key(key.to_s, 2); end\n"
    "  def self.wait_frame(fps = 60)\n"
    "    raise ArgumentError unless fps == 30 || fps == 60\n"
    "    read_key(fps, true, true)\n"
    "  end\n"
    "  def self.clear\n"
    "    @frame = \"\\e[2J\\e[H\"\n"
    "    nil\n"
    "  end\n"
    "  def self.draw(x, y, text, color = :default)\n"
    "    raise ArgumentError unless x.is_a?(Integer) && y.is_a?(Integer) && x >= 0 && y >= 0\n"
    "    palette = [:black, :red, :green, :yellow, :blue, :magenta, :cyan, :white]\n"
    "    code = 30 + (palette.index(color) || 9)\n"
    "    @frame ||= ''\n"
    "    @frame << \"\\e[#{y+1};#{x+1}H\\e[#{code}m#{text}\\e[0m\"\n"
    "    raise 'frame too large' if @frame.bytesize > 65536\n"
    "    nil\n"
    "  end\n"
    "  def self.refresh\n"
    "    print @frame if @frame\n"
    "    __flush\n"
    "    @frame = ''\n"
    "    nil\n"
    "  end\n"
    "  def self.sleep(ms); read_key(ms, true); end\n"
    "end\n"
    "class IO\n"
    "  def initialize; @pending = ''; end\n"
    "  def self.select(readers, writers=nil, errors=nil, seconds=nil)\n"
    "    raise ArgumentError unless readers == [STDIN] && !writers && !errors\n"
    "    STDIN.ready?(seconds) ? [[STDIN], [], []] : nil\n"
    "  end\n"
    "  def ready?(seconds)\n"
    "    if @pending.empty?\n"
    "      key = Terminal.read_key(seconds.nil? ? -1 : (seconds * 1000).to_i)\n"
    "      @pending << key if key\n"
    "    end\n"
    "    !@pending.empty?\n"
    "  end\n"
    "  def sysread(n)\n"
    "    raise ArgumentError if n < 0\n"
    "    return '' if n == 0\n"
    "    ready?(nil)\n"
    "    result = @pending[0,n]\n"
    "    @pending = @pending[n..-1] || ''\n"
    "    result\n"
    "  end\n"
    "  def flush; Terminal.__flush; self; end\n"
    "  def print(*args); Kernel.print(*args); end\n"
    "  def puts(*args); Kernel.puts(*args); end\n"
    "end\n"
    "STDIN = $stdin = IO.new\n"
    "STDOUT = $stdout = IO.new\n"
    "module Kernel\n"
    "  module_function\n"
    "  def gets\n"
    "    line = ''\n"
    "    loop do\n"
    "      c = STDIN.sysread(1)\n"
    "      return nil if c == \"\\x04\" && line.empty?\n"
    "      return line if c == \"\\x04\"\n"
    "      if c == \"\\x7f\"\n"
    "        unless line.empty?; line.chop!; print \"\\b \\b\"; end\n"
    "      else\n"
    "        print c; line << c\n"
    "        return line if c == \"\\n\"\n"
    "      end\n"
    "    end\n"
    "  end\n"
    "end\n");
}
