/* Only the JSPI build can suspend a Ruby call while the worker receives keys. */
EM_ASYNC_JS(int, terminal_wait, (int ms, int sleep_only, char *buffer), {
  const key = await Module.waitKey(ms, sleep_only);
  return key ? stringToUTF8(key, buffer, 16) : 0;
});

static mrb_value
terminal_read(mrb_state *mrb, mrb_value self)
{
  mrb_int ms = -1;
  mrb_bool sleep_only = FALSE;
  mrb_get_args(mrb, "|ib", &ms, &sleep_only);
  if (ms < -1 || ms > 2147483647 || (sleep_only && ms < 0)) {
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid timeout in milliseconds");
  }
  char key[16];
  int n = terminal_wait((int)ms, sleep_only, key);
  return n ? mrb_str_new(mrb, key, n) : mrb_nil_value();
}

static void
install_terminal(mrb_state *mrb)
{
  struct RClass *term = mrb_define_module(mrb, "Terminal");
  mrb_define_module_function(mrb, term, "read_key", terminal_read, MRB_ARGS_OPT(2));
  /* A small stdin adapter for terminal programs. No host descriptors or shell. */
  mrb_load_string(mrb,
    "module Terminal\n"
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
    "  def flush; self; end\n"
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
