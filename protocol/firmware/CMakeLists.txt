# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT

if(CONFIG_ZMK_WAFER_PROTOCOL)

  if(NOT EXISTS ${ZEPHYR_ZMK_STUDIO_MESSAGES_MODULE_DIR}/proto/zmk/custom.proto)
    message(FATAL_ERROR
      "zmk-wafer-protocol needs zmk-studio-messages with custom subsystems. "
      "Put it into config/west.yml, protocol/README.md says how.")
  endif()

  list(APPEND CMAKE_MODULE_PATH ${ZEPHYR_BASE}/modules/nanopb)
  include(nanopb)
  set(NANOPB_GENERATE_CPP_STANDALONE OFF)
  # In the cache, because ZMK includes nanopb after us. That is a second time and
  # does nothing, so ZMK would miss what the first time has set only for us.
  set(NANOPB_GENERATE_CPP_APPEND_PATH TRUE CACHE INTERNAL "Look for imports next to a file")

  # The app target cannot take generated files from here, a library can.
  zephyr_library()

  # ZMK itself has no custom subsystems yet. A fork that has them brings its own.
  if(NOT EXISTS ${APPLICATION_SOURCE_DIR}/include/zmk/studio/custom.h)
    zephyr_include_directories(include)
    zephyr_linker_sources(SECTIONS linker/custom-subsystems.ld)
    nanopb_generate_cpp(custom_srcs custom_hdrs
      RELPATH ${ZEPHYR_ZMK_STUDIO_MESSAGES_MODULE_DIR}
      ${ZEPHYR_ZMK_STUDIO_MESSAGES_MODULE_DIR}/proto/zmk/custom.proto)
    zephyr_library_sources(${custom_srcs} ${custom_hdrs})
    target_sources(app PRIVATE src/custom_subsystem.c)
    # studio.pb.h looks for it next to itself.
    target_include_directories(app PRIVATE ${CMAKE_CURRENT_BINARY_DIR}/proto/zmk)
  endif()

  nanopb_generate_cpp(wafer_srcs wafer_hdrs
    RELPATH ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/proto/wafer/dts.proto)
  zephyr_library_sources(${wafer_srcs} ${wafer_hdrs})
  zephyr_library_include_directories(${CMAKE_CURRENT_BINARY_DIR})

  # What the firmware tells about itself.
  set(documents ${CMAKE_CURRENT_BINARY_DIR}/wafer_documents.h)
  set(pack_args --out ${documents})
  if(CONFIG_ZMK_WAFER_PROTOCOL_SOURCE)
    list(APPEND pack_args --keymap ${KEYMAP_FILE})
  endif()
  if(CONFIG_ZMK_WAFER_PROTOCOL_TREE)
    list(APPEND pack_args --tree ${ZEPHYR_BINARY_DIR}/zephyr.dts)
  endif()
  execute_process(
    COMMAND ${PYTHON_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/scripts/pack.py ${pack_args}
    COMMAND_ERROR_IS_FATAL ANY)
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    ${KEYMAP_FILE} ${CMAKE_CURRENT_SOURCE_DIR}/scripts/pack.py)

  target_sources(app PRIVATE src/dts_subsystem.c)
  target_include_directories(app PRIVATE ${CMAKE_CURRENT_BINARY_DIR})
  add_dependencies(app ${ZEPHYR_CURRENT_LIBRARY})
endif()
