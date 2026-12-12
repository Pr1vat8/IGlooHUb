cmake_minimum_required(VERSION 3.22.1)
project(igloohub_p1 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(oboe REQUIRED CONFIG)
find_library(log-lib log)

# Shared 16-byte P1 wire protocol header from repository root
set(IGLOOHUB_PROTOCOL_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../../protocol")

add_library(igloohub_p1 SHARED
    p1_transport.cpp
    audio_engine.cpp
    jni_bridge.cpp
)

target_include_directories(igloohub_p1 PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}"
    "${IGLOOHUB_PROTOCOL_DIR}"
)

target_link_libraries(igloohub_p1 PRIVATE
    oboe::oboe
    ${log-lib}
)
