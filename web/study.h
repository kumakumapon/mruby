/* Learning tools run only in the normal, current-version VM. */
#include <mruby/debug.h>
#include <mruby/internal.h>
#include <mruby/proc.h>
#include <prism.h>

EM_JS(void, study_node, (const char *name, int depth, unsigned start, unsigned length), {
  Module.node(UTF8ToString(name), depth, start, length);
});

EM_JS(void, study_op, (const char *name, int depth, int offset, int line, int a, int b, int c, int count), {
  Module.op(UTF8ToString(name), depth, offset, line, [a, b, c].slice(0, count));
});

static pm_visit_result_t
visit_node(const pm_node_t *node, void *data)
{
  int depth = *(int *)data;
  study_node(pm_node_type(PM_NODE_TYPE(node)), depth, node->location.start, node->location.length);
  if (depth >= 256) return PM_VISIT_STOP;
  depth++;
  return pm_visit_child_nodes(node, visit_node, &depth) ? PM_VISIT_SKIP : PM_VISIT_STOP;
}

static void
instructions(mrb_state *mrb, const mrb_irep *irep, int depth)
{
  static const struct { const char *name; int count; } ops[] = {
#define OPCODE(name, args) {#name, #args[0] == 'Z' ? 0 : sizeof(#args) - 1},
#include <mruby/ops.h>
#undef OPCODE
  };
  for (const mrb_code *pc = irep->iseq; pc < irep->iseq + irep->ilen;) {
    struct mrb_insn_data d = mrb_decode_insn(pc);
    int offset = pc - irep->iseq;
    study_op(ops[d.insn].name, depth, offset, mrb_debug_get_line(mrb, irep, offset),
             d.a, d.b, d.c, ops[d.insn].count);
    pc = d.next;
  }
  for (int i = 0; i < irep->rlen; i++) instructions(mrb, irep->reps[i], depth + 1);
}

/* One dedicated Worker owns the REPL context until reset or termination. */
EMSCRIPTEN_KEEPALIVE int
study(const char *source, int mode)
{
  static mrb_state *mrb;
  static mrb_ccontext *ctx;
  if (!mrb) {
    mrb = mrb_open();
    if (MRB_OPEN_FAILURE(mrb)) return 1;
    input = "";
    install_console(mrb);
    ctx = mrb_ccontext_new(mrb);
    ctx->capture_errors = TRUE;
    mrb_ccontext_filename(mrb, ctx, mode ? "(source)" : "(repl)");
  }
  int arena = mrb_gc_arena_save(mrb);
  ctx->no_exec = mode != 0;
  mrb_value result = mrb_load_string_cxt(mrb, source, ctx);
  if (!mrb->exc) {
    if (mode == 1) {
      /* Compilation has initialized Prism's allocator for this mrb_state. */
      pm_arena_t *nodes = pm_arena_new();
      pm_parser_t *parser = pm_parser_new(nodes, (const uint8_t *)source, strlen(source), NULL);
      int depth = 0;
      pm_visit_node(pm_parse(parser), visit_node, &depth);
      pm_parser_free(parser);
      pm_arena_free(nodes);
    }
    else if (mode == 2) instructions(mrb, mrb_proc_ptr(result)->body.irep, 0);
    else {
      mrb_value repr = mrb_inspect(mrb, result);
      if (!mrb->exc && mrb_string_p(repr)) {
        write_bytes("=> ", 3, 0);
        write_bytes(RSTRING_PTR(repr), RSTRING_LEN(repr), 0);
        write_bytes("\n", 1, 0);
      }
    }
  }
  int failed = mrb->exc != NULL;
  if (failed) {
    mrb_print_error(mrb);
    mrb->exc = NULL;
  }
  mrb_gc_arena_restore(mrb, arena);
  return failed;
}
