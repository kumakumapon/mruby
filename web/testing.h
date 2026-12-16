/* Only a test invocation installs the assertion helpers. Results have a
 * separate channel so printing a line cannot be mistaken for a passing test. */
EM_JS(void, test_result, (const char *name, int ok, const char *reason), {
  Module.test(UTF8ToString(name), ok, UTF8ToString(reason));
});

static mrb_value
report_case(mrb_state *mrb, mrb_value self)
{
  char *name, *reason;
  mrb_bool ok;
  mrb_get_args(mrb, "zbz", &name, &ok, &reason);
  test_result(name, ok, reason);
  return mrb_nil_value();
}

static void
install_tests(mrb_state *mrb)
{
  mrb_define_method(mrb, mrb->kernel_module, "__report_case", report_case, MRB_ARGS_REQ(3));
  mrb_load_string(mrb,
    "module Kernel\n"
    "  def test(name)\n"
    "    begin\n"
    "      yield\n"
    "    rescue StandardError => e\n"
    "      __report_case(name.to_s, false, e.class.to_s + ': ' + e.message.to_s)\n"
    "    else\n"
    "      __report_case(name.to_s, true, '')\n"
    "    end\n"
    "  end\n"
    "  def assert(value, message = 'assertion failed')\n"
    "    raise message unless value\n"
    "  end\n"
    "  def assert_equal(expected, actual)\n"
    "    unless expected == actual\n"
    "      raise 'expected ' + expected.inspect + ', got ' + actual.inspect\n"
    "    end\n"
    "  end\n"
    "  def assert_raises(type)\n"
    "    begin\n"
    "      yield\n"
    "    rescue StandardError => e\n"
    "      raise e unless e.is_a?(type)\n"
    "      return e\n"
    "    end\n"
    "    raise 'expected ' + type.to_s\n"
    "  end\n"
    "end\n");
}
