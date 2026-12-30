/* Included by bridge.c in the debug build. Each worker owns one VM. */
#include <mruby/array.h>
#include <mruby/variable.h>
#include <mruby/error.h>
#include <mruby/debug.h>
#include <mruby/hash.h>
#include <mruby/irep.h>
#include <mruby/opcode.h>
#include <mruby/proc.h>
#include <mruby/string.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { DBG_CONTINUE, DBG_STEP, DBG_NEXT, DBG_OUT, DBG_FRAME };
enum { STOP_STEP, STOP_POINT, STOP_MANUAL, STOP_EXCEPTION, STOP_FRAME };
enum { DBG_LOCALS = 48, DBG_FRAMES = 24, DBG_TEXT = 128 };

static struct {
  const struct source_file *files;
  int file_count;
  /* Each project file has its own bitmap of uint16_t line numbers. */
  unsigned char breaks[MAX_FILES][UINT16_MAX / 8 + 1];
  int mode, stop_depth;
  int last_file, last_line, last_depth;
  uint32_t last_pc, ticks, visits;
  int trace;
  int profile_file;
  mrb_sym profile_mid;
  mrb_bool frame_seen;
} debugger;

/* Keep snapshots bounded even for binary strings, long identifiers and cycles.
 * No inspect/to_s calls: they could run user code inside the fetch hook. */
static void
debug_text(char *out, const char *s, size_t len, char prefix)
{
  size_t n = 0, i = 0;
  if (prefix) out[n++] = prefix;
  while (i < len && n + 6 < DBG_TEXT) {
    unsigned char c = s[i++];
    if (c == '\n' || c == '\r' || c == '\t' || c == '\0') {
      out[n++] = '\\';
      out[n++] = c == '\n' ? 'n' : c == '\r' ? 'r' : c == '\t' ? 't' : '0';
    }
    else {
      if (prefix == '"' && (c == '"' || c == '\\')) out[n++] = '\\';
      out[n++] = c;
    }
  }
  if (i < len) {
    while (i && ((unsigned char)s[i] & 0xc0) == 0x80) { i--; n--; }
    memcpy(out + n, "...", 3);
    n += 3;
  }
  if (prefix == '"') out[n++] = '"';
  out[n] = '\0';
}

static void
debug_symbol(mrb_state *mrb, mrb_sym sym, char *out, char prefix)
{
  mrb_int len;
  const char *s = mrb_sym_name_len(mrb, sym, &len);
  debug_text(out, s ? s : "?", s ? len : 1, prefix);
}

static const char *
debug_value(mrb_state *mrb, mrb_value v, char *out)
{
  if (mrb_nil_p(v)) return "nil";
  if (mrb_false_p(v)) return "false";
  if (mrb_true_p(v)) return "true";
  if (mrb_integer_p(v)) snprintf(out, DBG_TEXT, "%" MRB_PRId, mrb_integer(v));
#ifndef MRB_NO_FLOAT
  else if (mrb_float_p(v)) snprintf(out, DBG_TEXT, "%.15g", (double)mrb_float(v));
#endif
  else if (mrb_string_p(v)) debug_text(out, RSTRING_PTR(v), RSTRING_LEN(v), '"');
  else if (mrb_symbol_p(v)) debug_symbol(mrb, mrb_symbol(v), out, ':');
  else if (mrb_array_p(v)) snprintf(out, DBG_TEXT, "Array(%" MRB_PRId ")", (mrb_int)RARRAY_LEN(v));
  else if (mrb_hash_p(v)) snprintf(out, DBG_TEXT, "Hash(%" MRB_PRId ")", mrb_hash_size(mrb, v));
  else if (mrb_bigint_p(v)) return "<Integer>";
  else if (mrb_proc_p(v)) return "<Proc>";
  else if (mrb_range_p(v)) return "<Range>";
  else if (mrb_class_p(v)) return "<Class>";
  else return "<Object>";
  return out;
}

/* Traversal never invokes a Ruby accessor, iterator, hash or equality method. */
enum { TREE_DEPTH = 5, TREE_WIDTH = 64, TREE_ITEMS = 1024 };
struct traversal {
  int depth, remaining;
  int count[TREE_DEPTH + 1];
  const void *parents[TREE_DEPTH];
};

static void debug_node(mrb_state*, struct traversal*, const char*, mrb_value);

static int
debug_child(mrb_state *mrb, struct traversal *tree, const char *key, mrb_value val)
{
  if (!tree->remaining || tree->count[tree->depth] >= TREE_WIDTH) return 1;
  tree->remaining--;
  tree->count[tree->depth]++;
  debug_node(mrb, tree, key, val);
  return 0;
}

static int
debug_pair(mrb_state *mrb, mrb_value key, mrb_value val, void *data)
{
  char name[DBG_TEXT];
  return debug_child(mrb, data, debug_value(mrb, key, name), val);
}

static int
debug_field(mrb_state *mrb, mrb_sym id, mrb_value val, void *data)
{
  char name[DBG_TEXT];
  debug_symbol(mrb, id, name, 0);
  if (name[0] != '@') return 0;
  return debug_child(mrb, data, name, val);
}

static void
debug_node(mrb_state *mrb, struct traversal *tree, const char *name, mrb_value v)
{
  int depth = tree->depth;
  int flags = 0;
  char repr[DBG_TEXT];
  const char *value = debug_value(mrb, v, repr);
  mrb_bool expand = mrb_array_p(v) || mrb_hash_p(v) || mrb_object_p(v);
  if (expand) {
    for (int i = 0; i < depth; i++) {
      if (tree->parents[i] == mrb_ptr(v)) flags |= 2;
    }
    if (depth == TREE_DEPTH || !tree->remaining) flags |= 1;
  }
  if (mrb_string_p(v) && (RSTRING_LEN(v) >= DBG_TEXT - 8 || strlen(value) >= DBG_TEXT - 8)) flags |= 1;
  snapshot_local(depth, name, value, flags, expand || mrb_string_p(v) ? (uintptr_t)mrb_ptr(v) : 0);
  if (!expand || flags) return;
  tree->parents[depth] = mrb_ptr(v);
  tree->depth++;
  tree->count[tree->depth] = 0;
  if (mrb_array_p(v)) {
    for (mrb_int i = 0; i < RARRAY_LEN(v); i++) {
      char index[24];
      snprintf(index, sizeof(index), "[%" MRB_PRId "]", i);
      if (debug_child(mrb, tree, index, RARRAY_PTR(v)[i])) break;
    }
  }
  else if (mrb_hash_p(v)) mrb_hash_foreach(mrb, mrb_hash_ptr(v), debug_pair, tree);
  else mrb_iv_foreach(mrb, v, debug_field, tree);
  tree->depth--;
}

static void
debug_locals(mrb_state *mrb, const mrb_irep *irep, const mrb_value *regs, const struct RProc *proc)
{
  struct traversal tree = { .remaining = TREE_ITEMS };
  mrb_sym seen[DBG_LOCALS];
  int count = 0;
  if (mrb_object_p(regs[0])) mrb_iv_foreach(mrb, regs[0], debug_field, &tree);
  int limit = irep->nlocals;
  for (int scope = 0; scope < DBG_FRAMES; scope++) {
    for (int i = 1; irep->lv && i < limit && i <= DBG_LOCALS; i++) {
      mrb_sym id = irep->lv[i - 1];
      if (!id) continue;
      int j = 0;
      while (j < count && seen[j] != id) j++;
      if (j < count) continue; /* shadowed in a block */
      char name[DBG_TEXT];
      debug_symbol(mrb, id, name, 0);
      if (*name == '*' || *name == '&') continue;
      debug_node(mrb, &tree, name, regs[i]);
      seen[count++] = id;
      if (count == DBG_LOCALS) return;
    }
    if (!proc || MRB_PROC_LVAR_BOUNDARY_P(proc)) break;
    const struct REnv *env = MRB_PROC_ENV(proc);
    proc = proc->upper;
    if (!env || !env->stack || !proc || MRB_PROC_CFUNC_P(proc)) break;
    irep = proc->body.irep;
    if (!irep) break;
    regs = env->stack;
    limit = MRB_ENV_LEN(env) < irep->nlocals ? MRB_ENV_LEN(env) : irep->nlocals;
  }
}

/* Ignore Ruby frames belonging to the console and built-in gems. Resolve
 * paths to stable indices before another symbol lookup can reuse symbuf. */
static int
debug_file(const char *path)
{
  if (!strcmp(path, debugger.files[debugger.last_file].path)) return debugger.last_file;
  for (int i = 0; i < debugger.file_count; i++) {
    if (!strcmp(path, debugger.files[i].path)) return i;
  }
  return -1;
}

static void
debug_stack(mrb_state *mrb, int current_file, int line, const mrb_callinfo *top)
{
  for (int i = 0; i < DBG_FRAMES && i <= top - mrb->c->cibase; i++) {
    const mrb_callinfo *ci = top - i;
    if (!ci->proc || MRB_PROC_CFUNC_P(ci->proc)) continue;
    const mrb_irep *irep = ci->proc->body.irep;
    int index = current_file;
    int32_t at = line;
    if (i) {
      /* In a caller the PC has advanced past the call instruction. */
      const char *file;
      if (!irep || !ci->pc || ci->pc <= irep->iseq ||
          !mrb_debug_get_position(mrb, irep, ci->pc - irep->iseq - 1, &at, &file)) continue;
      index = debug_file(file);
      if (index < 0) continue;
    }
    char name[DBG_TEXT];
    if (ci->mid) debug_symbol(mrb, ci->mid, name, 0);
    snapshot_frame(ci->mid ? name : ci == mrb->c->cibase ? "<main>" : "<block>",
                   debugger.files[index].path, at);
  }
}

static void
debug_stats(mrb_state *mrb)
{
  snapshot_stats(mallinfo().uordblks, mrb->gc.live, mrb->gc.state, mrb->gc.malloc_increase, mrb->gc.gc_total_count);
}

static void
debug_stop(mrb_state *mrb, const mrb_callinfo *ci, int index, int line, int reason)
{
  snapshot_begin(debugger.files[index].path, line, reason);
  if (reason == STOP_EXCEPTION && mrb->exc) {
    struct RBasic *message = ((struct RException*)mrb->exc)->mesg;
    if (message && message->tt == MRB_TT_STRING) {
      char preview[DBG_TEXT];
      snapshot_exception(debug_value(mrb, mrb_obj_value(message), preview));
    }
  }
  debug_locals(mrb, ci->proc->body.irep, ci->stack, ci->proc);
  if (reason == STOP_POINT && !snapshot_accept()) return;
  debug_stack(mrb, index, line, ci);
  debug_stats(mrb);
  debugger.stop_depth = (int)(ci - mrb->c->cibase);
  debugger.mode = snapshot_pause();
  debugger.frame_seen = FALSE;
}

/* Native waits and raises can have helper frames above the user program. */
static void
debug_caller(mrb_state *mrb, int reason)
{
  const mrb_callinfo *ci = mrb->c->ci;
  for (;;) {
    if (ci->proc && !MRB_PROC_CFUNC_P(ci->proc)) {
      const mrb_irep *irep = ci->proc->body.irep;
      int32_t line;
      const char *path;
      if (irep && ci->pc && ci->pc > irep->iseq &&
          mrb_debug_get_position(mrb, irep, ci->pc - irep->iseq - 1, &line, &path)) {
        int index = debug_file(path);
        if (index >= 0) {
          debug_stop(mrb, ci, index, line, reason);
          return;
        }
      }
    }
    if (ci == mrb->c->cibase) return;
    ci--;
  }
}

/* Link only the web debug VM with --wrap. Capture the raising frame before
 * unwinding, including exceptions which will be handled by a rescue clause. */
void __real_mrb_keep_backtrace(mrb_state*, mrb_value);
void
__wrap_mrb_keep_backtrace(mrb_state *mrb, mrb_value exc)
{
  __real_mrb_keep_backtrace(mrb, exc);
  if (mrb->code_fetch_hook && mrb_exception_p(exc) && stop_on_exception()) {
    debug_caller(mrb, STOP_EXCEPTION);
  }
}

static void
debug_fetch(mrb_state *mrb, const mrb_irep *irep, const mrb_code *pc, mrb_value *regs)
{
  /* OP_ENTER has not initialized this frame's locals yet. */
  if (*pc == OP_ENTER || *pc == OP_NOP || *pc == OP_STOP) return;
  int32_t line;
  const char *file;
  uint32_t offset = pc - irep->iseq;
  if (!mrb_debug_get_position(mrb, irep, offset, &line, &file) || line > UINT16_MAX) return;
  int index = debug_file(file);
  if (index < 0) return;

  int depth = (int)(mrb->c->ci - mrb->c->cibase);
  if (index != debugger.profile_file || debugger.profile_mid != mrb->c->ci->mid) {
    char method[DBG_TEXT];
    debugger.profile_file = index;
    debugger.profile_mid = mrb->c->ci->mid;
    if (debugger.profile_mid) debug_symbol(mrb, debugger.profile_mid, method, 0);
    profile_method(index, debugger.profile_mid ? method : depth ? "<block>" : "<main>");
  }
  if ((++debugger.ticks & 8191) == 0 && pause_requested(TRUE) && debug_poll()) {
    debug_stop(mrb, mrb->c->ci, index, line, STOP_MANUAL);
    return;
  }
  /* A backwards edge can revisit a one-line loop. Returning from a call
   * into the middle of its source line is not a second visit. */
  int same = index == debugger.last_file && depth == debugger.last_depth && line == debugger.last_line &&
             offset > debugger.last_pc;
  /* A compiler-generated return after a loop may inherit the last body's
   * line even when the condition was false. Don't break there on exit. */
  int exit_jump = index == debugger.last_file && depth == debugger.last_depth && offset > debugger.last_pc &&
                  (*pc == OP_RETNIL || *pc == OP_RETURN);
  if ((depth < debugger.last_depth || exit_jump) && offset &&
      mrb_debug_get_line(mrb, irep, offset - 1) == line) same = 1;
  debugger.last_file = index;
  debugger.last_line = line;
  debugger.last_depth = depth;
  debugger.last_pc = offset;
  if (same) return;
  if (pause_requested(FALSE)) {
    debug_stop(mrb, mrb->c->ci, index, line, STOP_MANUAL);
    return;
  }
  if (debugger.trace && debugger.visits < 4097) {
    debugger.visits++;
    snapshot_begin(debugger.files[index].path, line, STOP_STEP);
    debug_locals(mrb, irep, regs, mrb->c->ci->proc);
    int reason = trace_visit(depth, mallinfo().uordblks, mrb->gc.gc_total_count);
    if (reason > 0) {
      debug_stop(mrb, mrb->c->ci, index, line, reason);
      return;
    }
    if (reason < 0) return; /* replay up to the selected visit */
  }
  if (debugger.mode == DBG_FRAME) return;
  if (debugger.mode == DBG_OUT && depth >= debugger.stop_depth) return;
  if (debugger.mode == DBG_NEXT && depth > debugger.stop_depth) return;
  if (debugger.mode == DBG_CONTINUE) {
    if (!(debugger.breaks[index][line / 8] & (1u << (line % 8)))) return;
    debug_stop(mrb, mrb->c->ci, index, line, STOP_POINT);
  }
  else debug_stop(mrb, mrb->c->ci, index, line, STOP_STEP);
}

static mrb_value
debug_time(mrb_state *mrb, mrb_value self)
{
  return mrb_float_value(mrb, trace_clock() / 1000.0);
}

static void
debug_setup(mrb_state *mrb, const struct source_file *files, int file_count, const char *breakpoints)
{
  memset(&debugger, 0, sizeof(debugger));
  debugger.profile_file = -1;
  debugger.files = files;
  debugger.file_count = file_count;
  debugger.mode = DBG_STEP;
  /* The worker serializes the immutable project indices as file:line. */
  const char *p = breakpoints;
  while (p && *p) {
    char *end;
    long index = strtol(p, &end, 10);
    if (end != p && *end == ':' && index >= 0 && index < file_count) {
      long line = strtol(end + 1, &end, 10);
      if (line > 0 && line <= UINT16_MAX && (!*end || *end == ',')) {
        debugger.breaks[index][line / 8] |= 1u << (line % 8);
        debugger.mode = DBG_CONTINUE;
      }
    }
    p = strchr(end, ',');
    if (p) p++;
  }
  debugger.trace = trace_enabled();
  if (debugger.trace) {
    mrb_define_class_method(mrb, mrb_class_get(mrb, "Time"), "__elapsed", debug_time, MRB_ARGS_NONE());
    mrb_load_string(mrb, "srand(12345)\ndef Time.now; Time.at(1704067200 + __elapsed); end");
    debugger.mode = debugger.trace == 2 ? DBG_STEP : DBG_CONTINUE;
  }
  mrb->code_fetch_hook = debug_fetch;
}
