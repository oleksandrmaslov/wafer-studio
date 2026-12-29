# The protocol

What Studio and a keyboard say to each other: what the official protocol can do,
where it ends, and an addition that lets a keyboard tell everything that stands in
its devicetree. The addition is small, optional, and works next to the official one.

Everything here about ZMK is read from its source (zmk `603bc3c`, messages `6cb4c28`)
and tried on that firmware in simulation. It compiles for a Corne with a nice!nano.
**It has not run on a physical keyboard yet.**

## What the official protocol can do

It has 18 questions. These are the ones that change something:

| Request                                                    | Changes                              |
| ---------------------------------------------------------- | ------------------------------------ |
| `set_layer_binding`                                        | what one key does                    |
| `set_layer_props`                                          | the name of a layer                  |
| `add_layer`, `move_layer`, `remove_layer`, `restore_layer` | which layers there are               |
| `set_active_physical_layout`                               | the shape of the keyboard            |
| `save_changes`, `discard_changes`, `reset_settings`        | keep, take back, or back to the file |

The rest reads: device, lock, behaviors, keymap, physical layouts, unsaved changes.

|                                                      | With Save, at once      | With a new firmware |
| ---------------------------------------------------- | ----------------------- | ------------------- |
| What a key does, with every behavior in the firmware | yes                     | yes                 |
| Name, order and number of layers                     | as far as there is room | yes                 |
| Combos, macros, tap dances, mod-morphs               | no                      | yes                 |
| Hold timing                                          | no                      | yes                 |
| Layers that open together, knobs                     | no                      | yes                 |
| Everything in the `.conf`                            | no                      | yes                 |

The second group is not only missing in the messages. ZMK compiles it into constants,
so there is nothing on a running keyboard that could be changed.

Things that are easy to get wrong:

- **There is no room for a new layer by default.** `add_layer` only takes back what is
  empty. Room comes from layers in the `.keymap` with `status = "reserved";`.
- **What is saved wins over a new firmware.** After a flash, saved keys stay on top of
  the new `.keymap` until `reset_settings`. Studio notices that and asks.
- **It has no version and no list of what it can do.** A question it does not know is
  answered with "not found" and the number 0 instead of the number of the question.
- **A keyboard with reserved layers says at its first start** that something is not saved,
  although nobody has changed anything. One Save settles it.
- **A key without anything on it** falls through to the layer below, as it should. Only the
  debug log of ZMK `603bc3c` stumbles over its empty name (`keymap.c`, line 715), and the
  simulator stops there when such a key is pressed.
- **It does not say what it leaves out.** A combo that somebody wrote is invisible, so an
  app that writes a new `.keymap` only from the answers would delete it.

## What the addition does

A firmware with this module carries three texts, packed:

- its `.keymap`, as somebody wrote it,
- its `.conf`,
- the devicetree that came out of them: every node of ZMK with all of its properties,
  includes and macros resolved.

An app reads them after the keyboard was unlocked, and knows every combo, macro, timing
and behavior, also those from other modules that it has never heard of. It can also ask
to be told which layers are on.

On a Corne with a nice!nano all of it takes 5.6 KB of flash and 250 bytes of RAM. A checksum says when nothing is new, so
an app reads them once for each firmware.

**It reads. It does not change the devicetree of a running keyboard yet**, see
[What comes next](#what-comes-next).

### The messages

[`firmware/proto/wafer/dts.proto`](./firmware/proto/wafer/dts.proto) has all of them:

| Question | Answer                                                              |
| -------- | ------------------------------------------------------------------- |
| `Hello`  | `About`: the version, the documents with size and checksum          |
| `Read`   | `Piece`: some bytes of one document, from a place on                |
| `Watch`  | `Layers`: which layers are on, then a notification with each change |

They do not travel in a channel of their own. They are the payload of
[custom Studio subsystems](https://github.com/cormoran/zmk-studio-messages) by cormoran
(MIT): field 100 of the official `Request`, `RequestResponse` and `Notification`. Our
name there is `wafer__dts`. That envelope is not part of official ZMK, but other modules
use it already, so one keyboard can have several of them.

### Who understands whom

| App          | Firmware              | What happens                                                  |
| ------------ | --------------------- | ------------------------------------------------------------- |
| ZMK Studio   | with the module       | As always. It never asks, so it never sees a difference.      |
| Wafer Studio | official ZMK          | One question more, answered with "not found". Then as always. |
| Wafer Studio | with the module       | Reads the files and follows the layers.                       |
| Wafer Studio | older or newer module | Both use what they share. Unknown fields are left out.        |

The first three are tested against real ZMK. A build on cormoran's fork of ZMK, which has
the envelope already, is prepared in `CMakeLists.txt` and **not tested**.

### Who can read it

Only an app that the keyboard was unlocked for, the same as for keys. The texts are also
in the firmware file: who has the `.uf2` has your `.keymap`. If there is something in it
that is nobody's business, leave it out:

```ini
CONFIG_ZMK_WAFER_PROTOCOL_SOURCE=n  # not the .keymap and the .conf
CONFIG_ZMK_WAFER_PROTOCOL_TREE=n    # not the devicetree. It has the macros as well.
```

## Put it on a keyboard

Official ZMK stays as it is. In `config/west.yml` of your zmk-config:

```yaml
manifest:
  remotes:
    - name: zmkfirmware
      url-base: https://github.com/zmkfirmware
    - name: oleksandrmaslov
      url-base: https://github.com/oleksandrmaslov
    - name: cormoran
      url-base: https://github.com/cormoran
  projects:
    # The messages with the envelope. Above zmk, so that they count.
    - name: zmk-studio-messages
      remote: cormoran
      revision: 89b81d2e587fce807b668dff2a6967a40beef421
      path: modules/msgs/zmk-studio-messages
    - name: wafer-studio
      remote: oleksandrmaslov
      revision: main
      clone-depth: 1
    - name: zmk
      remote: zmkfirmware
      revision: main
      import: app/west.yml
  self:
    path: config
```

The keyboard needs [ZMK Studio](https://zmk.dev/docs/features/studio) switched on. There
is nothing else to do: the module is on by itself, and says in the build log what it
packed. To go back, remove the two projects, or set `CONFIG_ZMK_WAFER_PROTOCOL=n`.

## What comes next

Changing a combo or a timing on a running keyboard. This part is a plan, nothing of it
is built. The numbers 10 to 19 in the messages are kept free for it.

1. **Set a property by its place**, with values as in the devicetree:
   `/behaviors/mod_tap`, `tapping-term-ms`, `<180>`. The keyboard answers with one of
   three: it works now, after a restart, or only with a new firmware. So an app needs no
   list of what can be changed, and what cannot is still written to the `.keymap`.
2. **Behaviors that read from memory** instead of constants. Hold-taps, combos, macros
   and tap dances each need a version of their own for that. Modules by others do it for
   some of them already, in the same envelope, and are the first place to look.
3. **New nodes in places kept free**, as ZMK does with reserved layers. A devicetree is
   fixed when it is compiled, so "one more combo" needs a place that was there before.
4. **Saved by path and with the checksum of the firmware**, so that a new firmware does
   not get old values without anybody noticing.

Whoever changes `dts.proto`: a number that was used once is never used for something
else, and what a side does not know it leaves out.

## Try it without a keyboard

`simulator/` is a small keyboard that runs real ZMK as a program on Linux. Its keys and
its Studio connection are two serial ports. ZMK itself is not patched for it.

In a [ZMK workspace](https://zmk.dev/docs/development/local-toolchain/setup) that has the
messages from above, with `STUDIO` as the folder of this repository:

```sh
west build -s app -d build/module -b native_sim//zmk_test_mock -- \
  -DZMK_CONFIG=$STUDIO/protocol/simulator/corne \
  -DDTS_EXTRA_CPPFLAGS=-DZMK_BEHAVIORS_KEEP_ALL \
  "-DZMK_EXTRA_MODULES=$STUDIO;$STUDIO/protocol/simulator"
```

Build it a second time into `build/official` without `$STUDIO;` and with the official
messages, then:

```sh
pip install grpcio-tools
python3 simulator/test.py build/module/zephyr/zmk.exe build/official/zephyr/zmk.exe \
  modules/msgs/zmk-studio-messages
```

It checks that official ZMK answers and goes on, that a locked keyboard tells nothing,
that every text arrives whole and unchanged, that the layers are right while keys are
held, and that the official protocol works next to all of it.

## Licence

This folder is under the MIT licence, like ZMK, so that it can go into any firmware.
`custom_subsystem.c`, `custom.h` and `custom-subsystems.ld` are shortened from cormoran's
fork of ZMK. The rest of the repository is under Apache-2.0.
